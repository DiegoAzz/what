import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { type OrderItem, orderItemLabel } from "@/lib/order-items";
import { notifyOrderReady } from "@/lib/order-ready-push";
import { notifyOrderStatus, type OrderStatusContact } from "@/lib/order-status-notification";
import { tableIdPattern } from "@/lib/restaurant-table";
import type { KitchenTicket } from "@/lib/staff-orders";
import { advanceTableRound, lockTableBill } from "@/lib/table-bills-server";
import { requireStaffModule } from "@/lib/tenant";

const headers = { "Cache-Control": "private, no-store" };
const denied = () => NextResponse.json({ error: "Acceso exclusivo de cocina." }, { status: 403, headers });
const pendingOrder = `(o.status = 'pending' AND (o.payment_method = 'cash' OR o.restaurant_table_id IS NOT NULL
   OR (COALESCE(o.fulfillment_mode, 'delivery') = 'delivery' AND o.payment_method IS NULL)))`;

export async function GET() {
  const ctx = await requireStaffModule("kitchen");
  if (!ctx) return denied();
  const { rows } = await query<Omit<KitchenTicket, "items"> & { items: OrderItem[]; legacyName: string | null }>(
    `SELECT * FROM (
       SELECT o.id AS "orderId", ranked.id AS "roundId", ranked.number::int AS "roundNumber",
              t.name AS "tableName", o.fulfillment_mode AS fulfillment,
              ranked.items, ranked.observations, ranked.status, ranked.created_at, NULL AS "legacyName"
       FROM orders o
       JOIN LATERAL (
         SELECT r.*, row_number() OVER (ORDER BY r.created_at, r.id) AS number FROM table_bill_rounds r WHERE r.order_id = o.id
       ) ranked ON ranked.status IN ('pending','preparing')
       JOIN restaurant_tables t ON t.id = o.restaurant_table_id
       WHERE o.business_id = $1 AND o.is_table_bill AND o.status <> 'cancelled'
       UNION ALL
       SELECT o.id, NULL, NULL, COALESCE(t.name, o.customer_data->>'mesa'), o.fulfillment_mode, o.items,
              o.observations, o.status, o.created_at, p.name
       FROM orders o JOIN products p ON p.id = o.product_id
       LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
       WHERE o.business_id = $1 AND o.type = 'fisico' AND NOT o.is_table_bill
         AND (o.status IN ('paid', 'preparing') OR ${pendingOrder})
     ) tickets ORDER BY created_at, "orderId", "roundId"`, [ctx.business.id],
  );
  return NextResponse.json({ tickets: rows.map(({ legacyName, items, ...ticket }) => ({
    ...ticket, items: items.length ? items.map(orderItemLabel) : legacyName ? [legacyName] : [],
  })) }, { headers });
}

export async function POST(request: Request) {
  const ctx = await requireStaffModule("kitchen");
  if (!ctx) return denied();
  const body = request.headers.get("content-type")?.startsWith("application/json") ? await request.json().catch(() => null) : null;
  const { orderId, roundId, status } = body ?? {};
  if (typeof orderId !== "string" || !tableIdPattern.test(orderId) || (roundId !== null && (typeof roundId !== "string" || !tableIdPattern.test(roundId)))
    || (status !== "preparing" && status !== "ready")) {
    return NextResponse.json({ error: "Revisa el pedido y su estado." }, { status: 400, headers });
  }
  const conflict = () => NextResponse.json({ error: "El pedido ya cambió. Revisa la lista de cocina." }, { status: 409, headers });
  if (roundId) {
    const changed = await withTransaction(async (client) => {
      const bill = await lockTableBill(client, ctx.business.id, orderId);
      return Boolean(bill && bill.status !== "cancelled" && await advanceTableRound(client, ctx.business.id, bill, roundId, status));
    });
    if (!changed) return conflict();
    if (status === "ready") after(async () => {
      const ready = await query("SELECT 1 FROM orders WHERE id = $1 AND status = 'ready'", [orderId]);
      if (ready.rowCount) await notifyOrderReady(orderId, "dine_in").catch(() => undefined);
    });
  } else {
    const { rows: [order] } = await query<OrderStatusContact>(
      `UPDATE orders o SET status = $3, status_updated_at = NOW(),
         panel_reviewed_at = CASE WHEN panel_alert_at IS NOT NULL THEN COALESCE(panel_reviewed_at, NOW()) ELSE panel_reviewed_at END
       WHERE o.id = $1 AND o.business_id = $2 AND o.type = 'fisico' AND NOT o.is_table_bill
         AND CASE WHEN $3 = 'ready' THEN o.status = 'preparing' ELSE o.status = 'paid' OR ${pendingOrder} END
       RETURNING o.id, o.session_id, o.customer_phone, o.type, o.fulfillment_mode`,
      [orderId, ctx.business.id, status],
    );
    if (!order) return conflict();
    await notifyOrderStatus(ctx.business, order, status).catch(() => console.error("[Cocina] No se pudo enviar el aviso"));
  }
  return NextResponse.json({ ok: true }, { headers });
}
