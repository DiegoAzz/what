import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { query } from "./db";
import { itemSubtotal, type OrderItem } from "./order-items";
import { customerCancellationMinutes, restoreReservedTableStock, tableOrderCancellationCookie } from "./order-customer-cancellation";
import { maxOrderCents } from "./product-options";
import { tableIdPattern } from "./restaurant-table";
import { storefrontIdentity } from "./storefront-server";
import { remainingTableItems, centsForUnits, type TableBill, type TableBillAllocation, type TablePaymentMethod, type TableRoundStatus } from "./table-bills";

export type OpenTableBill = { id: string; currency: string; total: string };
type LockedBill = { id: string; items: OrderItem[]; status: string; paid_at: string | null; table_bill_revision: number };

export async function lockOpenTableBill(client: PoolClient, tableId: string) {
  return (await client.query<OpenTableBill>(
    `SELECT id, currency, total FROM orders WHERE restaurant_table_id = $1
       AND is_table_bill AND paid_at IS NULL AND status <> 'cancelled' FOR UPDATE`, [tableId],
  )).rows[0] ?? null;
}

export async function appendTableBillRound(client: PoolClient, openBill: OpenTableBill | null, input: {
  tableId: string; businessId: string; requestId: string; currency: string; items: OrderItem[];
  session?: { id: string; phone: string }; customerData?: Record<string, string>;
  observations: string | null; notifyPanel: boolean;
  staff?: { id: string; name: string };
}) {
  const added = itemSubtotal(input.items);
  const sameCurrency = !openBill || openBill.currency === input.currency;
  if (!sameCurrency) return { kind: "currency" } as const;
  if (Math.round(Number(openBill?.total ?? 0) * 100) + Math.round(added * 100) > maxOrderCents) return { kind: "too_large" } as const;

  const roundId = randomUUID();
  const lines = input.items.map((item, index) => ({ ...item, lineId: `${roundId}:${index}` }));
  const serialized = JSON.stringify(lines);
  let orderId = openBill?.id;
  if (!orderId) {
    const phone = input.session?.phone ?? `web:table:${input.tableId}:${input.requestId}`;
    const sessionId = input.session?.id ?? (await client.query<{ id: string }>(
      `INSERT INTO sessions (business_id, phone, step) VALUES ($1, $2, 'ESPERANDO_PAGO') RETURNING id`,
      [input.businessId, phone],
    )).rows[0].id;
    const order = await client.query<{ id: string }>(
      `INSERT INTO orders (business_id, session_id, product_id, customer_phone, type, subtotal, total,
        items, fulfillment_mode, restaurant_table_id, currency, customer_data, is_table_bill, table_bill_revision, panel_alert_at)
       VALUES ($1, $2, $3, $4, 'fisico', $5, $5, $6, 'dine_in', $7, $8, $9, TRUE, 1, CASE WHEN $10 THEN NOW() END)
       RETURNING id`, [input.businessId, sessionId, lines[0].productId, phone, added, serialized,
        input.tableId, input.currency, JSON.stringify(input.customerData ?? {}), input.notifyPanel],
    );
    orderId = order.rows[0].id;
  } else {
    await client.query(
      `UPDATE orders SET items = items || $2::jsonb, subtotal = subtotal + $3, total = total + $3,
         status = 'pending', status_updated_at = NOW(), table_bill_revision = table_bill_revision + 1,
         panel_alert_at = CASE WHEN $4 THEN NOW() ELSE panel_alert_at END,
         panel_reviewed_at = CASE WHEN $4 THEN NULL ELSE panel_reviewed_at END WHERE id = $1`,
      [orderId, serialized, added, input.notifyPanel],
    );
  }
  await client.query(
    `INSERT INTO table_bill_rounds (id, order_id, table_id, request_id, session_id, items, observations, ordered_by, staff_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [roundId, orderId, input.tableId, input.requestId, input.session?.id ?? null, serialized, input.observations,
      input.staff ? `Tomado por ${input.staff.name}` : input.customerData?.nombre ?? null, input.staff?.id ?? null],
  );
  for (const item of lines) {
    if (item.reservedStock) {
      await client.query("UPDATE products SET stock = stock - $2 WHERE id = $1 AND business_id = $3",
        [item.productId, item.quantity, input.businessId]);
    }
  }
  return { kind: "added", orderId, total: Number(openBill?.total ?? 0) + added } as const;
}

export async function readTableBills(businessId: string, closed: boolean, focus: string | null) {
  const { rows } = await query<TableBill>(
    `SELECT o.id, t.id AS "tableId", t.name AS "tableName", COALESCE(o.currency, 'COP') AS currency, o.total::float8 AS total,
            o.table_bill_revision AS revision, o.paid_at AS "paidAt", o.bill_requested_at AS "requestedAt", o.status,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'items', r.items,
                'observations', r.observations, 'orderedBy', r.ordered_by, 'status', r.status, 'createdAt', r.created_at)
                ORDER BY r.created_at, r.id) FROM table_bill_rounds r WHERE r.order_id = o.id), '[]') AS rounds,
            COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'amountCents', p.amount_cents,
                'payer', p.payer, 'method', p.method, 'allocations', p.allocations, 'createdAt', p.created_at)
                ORDER BY p.created_at, p.id) FROM table_bill_payments p WHERE p.order_id = o.id), '[]') AS payments
     FROM orders o JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     WHERE o.business_id = $1 AND o.is_table_bill AND
       (o.id = $3 OR CASE WHEN $2 THEN o.paid_at IS NOT NULL OR o.status = 'cancelled'
             ELSE o.status <> 'cancelled' AND (o.paid_at IS NULL OR o.status <> 'delivered') END)
     ORDER BY (o.id = $3) DESC NULLS LAST, o.bill_requested_at IS NOT NULL AND o.paid_at IS NULL DESC, o.status_updated_at DESC, o.id
     LIMIT (CASE WHEN $2 THEN 50 END)`, [businessId, closed, focus],
  );
  return rows;
}

export async function lockTableBill(client: PoolClient, businessId: string, orderId: string) {
  return (await client.query<LockedBill>(
    `SELECT id, items, status, paid_at, table_bill_revision FROM orders
     WHERE id = $1 AND business_id = $2 AND is_table_bill FOR UPDATE`, [orderId, businessId],
  )).rows[0];
}

async function readTableBillPayments(client: PoolClient, orderId: string) {
  return (await client.query<{ id: string; allocations: TableBillAllocation[] }>(
    "SELECT id, allocations FROM table_bill_payments WHERE order_id = $1", [orderId],
  )).rows;
}

export async function collectTableBill(client: PoolClient, bill: LockedBill, input: {
  requestId: string; revision: number; payer: string | null; method: TablePaymentMethod; allocations: TableBillAllocation[] | null;
}) {
  const payments = await readTableBillPayments(client, bill.id);
  if (payments.some(({ id }) => id === input.requestId)) return true;
  if (bill.paid_at || bill.status === "cancelled" || bill.table_bill_revision !== input.revision) return false;

  const remaining = remainingTableItems(bill.items, payments);
  const allocations = input.allocations ?? remaining.map(({ lineId, quantity }) => ({ lineId, quantity }));
  if (!allocations.length || new Set(allocations.map(({ lineId }) => lineId)).size !== allocations.length) return false;

  const available = new Map(remaining.map((item) => [item.lineId, item]));
  let amountCents = 0;
  let units = 0;
  for (const { lineId, quantity } of allocations) {
    const item = available.get(lineId);
    if (!item || !Number.isInteger(quantity) || quantity < 1 || quantity > item.quantity) return false;
    amountCents += centsForUnits(item, quantity);
    units += quantity;
  }
  const closed = units === remaining.reduce((total, item) => total + item.quantity, 0);
  await client.query(
    `INSERT INTO table_bill_payments (id, order_id, amount_cents, payer, method, allocations) VALUES ($1,$2,$3,$4,$5,$6)`,
    [input.requestId, bill.id, amountCents, input.payer, input.method, JSON.stringify(allocations)],
  );
  await client.query(
    `UPDATE orders SET paid_at = CASE WHEN $2 THEN NOW() ELSE paid_at END, status_updated_at = NOW(),
       table_bill_revision = table_bill_revision + 1 WHERE id = $1`, [bill.id, closed],
  );
  return true;
}

const roundNext: Partial<Record<TableRoundStatus, TableRoundStatus>> = { pending: "preparing", preparing: "ready", ready: "delivered" };
const roundPriority: TableRoundStatus[] = ["pending", "preparing", "ready", "delivered"];

export async function advanceTableRound(client: PoolClient, businessId: string, bill: LockedBill, roundId: string, status: TableRoundStatus, customer = false) {
  const { rows: [round] } = await client.query<{ items: OrderItem[]; status: TableRoundStatus; can_cancel: boolean }>(
    `SELECT items, status, created_at + ($3 * INTERVAL '1 minute') > clock_timestamp() AS can_cancel
     FROM table_bill_rounds WHERE id = $1 AND order_id = $2`, [roundId, bill.id, customerCancellationMinutes],
  );
  if (!round) return false;
  if (round.status === status) return true;
  if (status === "cancelled") {
    if (round.status !== "pending" || bill.paid_at || (customer && !round.can_cancel)) return false;
    const ids = new Set(round.items.map(({ lineId }) => lineId));
    const payments = await readTableBillPayments(client, bill.id);
    if (payments.some((payment) => payment.allocations.some(({ lineId }) => ids.has(lineId)))) return false;
    await restoreReservedTableStock(client, businessId, round.items);
  } else if (roundNext[round.status] !== status) return false;

  await client.query("UPDATE table_bill_rounds SET status = $2 WHERE id = $1", [roundId, status]);
  const { rows } = await client.query<{ items: OrderItem[]; status: TableRoundStatus }>(
    "SELECT items, status FROM table_bill_rounds WHERE order_id = $1 AND status <> 'cancelled' ORDER BY created_at, id", [bill.id],
  );
  const items = rows.flatMap((entry) => entry.items);
  const statuses = new Set(rows.map((entry) => entry.status));
  const current = roundPriority.find((step) => statuses.has(step)) ?? "cancelled";
  await client.query(
    `UPDATE orders SET status = $2, items = $3, subtotal = $4, total = $4, status_updated_at = NOW(),
       table_bill_revision = table_bill_revision + 1, panel_reviewed_at = NOW() WHERE id = $1`,
    [bill.id, current, JSON.stringify(items), itemSubtotal(items)],
  );
  return true;
}

export async function tableBillParticipant(orderId: string, businessId: string) {
  const token = (await cookies()).get(tableOrderCancellationCookie(orderId))?.value ?? "";
  const { rows: [qrRound] } = tableIdPattern.test(token) ? await query<{ id: string }>(
    "SELECT id FROM table_bill_rounds WHERE order_id = $1 AND request_id = $2 AND session_id IS NULL AND staff_user_id IS NULL", [orderId, token],
  ) : { rows: [] };
  if (qrRound) return qrRound.id;
  const identity = await storefrontIdentity(businessId);
  if (!identity) return null;
  return (await query<{ id: string }>(
    `SELECT r.id FROM table_bill_rounds r JOIN sessions s ON s.id = r.session_id
     WHERE r.order_id = $1 AND s.business_id = $2 AND s.phone = $3 ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
    [orderId, businessId, identity.phone],
  )).rows[0]?.id ?? null;
}

export async function readPublicTableBill(orderId: string, participantRound: string | null) {
  const { rows: [bill] } = await query<{ paidCents: number; correctionId: string | null; correctionUntil: string | null }>(
    `SELECT COALESCE((SELECT SUM(amount_cents) FROM table_bill_payments WHERE order_id = $1),0)::float8 AS "paidCents",
            r.id AS "correctionId", r.created_at + ($3 * INTERVAL '1 minute') AS "correctionUntil"
     FROM orders o LEFT JOIN table_bill_rounds r ON r.order_id = o.id AND r.id = $2 AND r.status = 'pending'
           AND r.created_at + ($3 * INTERVAL '1 minute') > clock_timestamp()
           AND NOT EXISTS (SELECT 1 FROM table_bill_payments p JOIN LATERAL jsonb_array_elements(p.allocations) a ON TRUE
                           WHERE p.order_id = o.id AND a->>'lineId' LIKE r.id::text || ':%')
     WHERE o.id = $1`, [orderId, participantRound, customerCancellationMinutes],
  );
  return bill;
}

export async function markTableBillRequested(businessId: string, orderId: string) {
  const { rows: [updated] } = await query<{ table_name: string; demo_profile: string | null }>(
    `UPDATE orders o SET bill_requested_at = NOW(), panel_alert_at = CASE WHEN b.demo_profile IS NULL THEN NOW() END,
       panel_reviewed_at = NULL FROM restaurant_tables t, businesses b
     WHERE o.id = $1 AND o.business_id = $2 AND o.is_table_bill AND o.paid_at IS NULL AND o.status <> 'cancelled'
       AND o.bill_requested_at IS NULL AND t.id = o.restaurant_table_id AND b.id = o.business_id
     RETURNING t.name AS table_name, b.demo_profile`, [orderId, businessId],
  );
  return updated;
}
