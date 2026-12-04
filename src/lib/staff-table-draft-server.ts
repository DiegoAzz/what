import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import { cartItemKey, orderItemLabel, type CartItem, type OrderItem } from "./order-items";
import { parseOrderObservations } from "./order-observations";
import { readOptionIds } from "./product-options";
import { activeTableQuery, tableIdPattern } from "./restaurant-table";
import type { StaffDraftState, StaffOpenBill } from "./staff-table-draft";

export function validDraftVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 86400000;
}

export function parseStaffDraft(value: unknown): StaffDraftState | null {
  if (!value || typeof value !== "object") return null;
  const { version, draft } = value as Partial<StaffDraftState>;
  if (!validDraftVersion(version)) return null;
  if (draft === null) return { version, draft };
  if (!draft || !Array.isArray(draft.items) || !draft.items.length || draft.items.length > 50 ||
      (draft.billId !== null && (typeof draft.billId !== "string" || !tableIdPattern.test(draft.billId)))) return null;
  const observations = parseOrderObservations(draft.observations);
  if (observations === undefined) return null;
  const items: CartItem[] = [];
  for (const item of draft.items) {
    if (!item || typeof item.productId !== "string" || !tableIdPattern.test(item.productId) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) return null;
    const optionIds = readOptionIds(item.optionIds);
    if (!optionIds) return null;
    items.push({ productId: item.productId.toLowerCase(), quantity: item.quantity, optionIds });
  }
  if (new Set(items.map(cartItemKey)).size !== items.length) return null;
  return { version, draft: { billId: draft.billId, items, observations: observations ?? "" } };
}

export async function writeStaffDraft(client: PoolClient, tableId: string, userId: string, state: StaffDraftState, sent = false) {
  const result = await client.query(
    `INSERT INTO staff_table_drafts (table_id, user_id, version, payload) VALUES ($1, $2, $3, $4)
     ON CONFLICT (table_id, user_id) DO UPDATE SET version = EXCLUDED.version, payload = EXCLUDED.payload
     WHERE staff_table_drafts.version < EXCLUDED.version OR (staff_table_drafts.version = EXCLUDED.version
       AND ($5::boolean OR staff_table_drafts.payload IS NOT DISTINCT FROM EXCLUDED.payload))`,
    [tableId, userId, state.version, state.draft ? JSON.stringify(state.draft) : null, sent],
  );
  return Boolean(result.rowCount);
}

export async function saveStaffDraft(tableId: string, businessId: string, userId: string, state: StaffDraftState) {
  return withTransaction(async (client) => {
    const active = await client.query(`${activeTableQuery} AND b.id = $2 FOR UPDATE OF t`, [tableId, businessId]);
    if (!active.rowCount) return null;
    return writeStaffDraft(client, tableId, userId, state);
  });
}

export async function readStaffDraft(tableId: string, userId: string) {
  return (await query<StaffDraftState>(
    "SELECT version::float8 AS version, payload AS draft FROM staff_table_drafts WHERE table_id = $1 AND user_id = $2",
    [tableId, userId],
  )).rows[0] ?? null;
}

export async function readStaffOpenBill(tableId: string, businessId: string): Promise<StaffOpenBill | null> {
  type StoredBill = Omit<StaffOpenBill, "rounds"> & { rounds: (Omit<StaffOpenBill["rounds"][number], "items"> & { items: OrderItem[] })[] };
  const bill = (await query<StoredBill>(
    `SELECT o.id, o.bill_requested_at IS NOT NULL AS requested,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'items', r.items, 'observations', r.observations)
         ORDER BY r.created_at, r.id) FROM table_bill_rounds r WHERE r.order_id = o.id), '[]') AS rounds
     FROM orders o WHERE o.restaurant_table_id = $1 AND o.business_id = $2 AND o.is_table_bill
       AND o.paid_at IS NULL AND o.status <> 'cancelled'`, [tableId, businessId],
  )).rows[0];
  return bill ? { ...bill, rounds: bill.rounds.map((round) => ({ ...round, items: round.items.map(orderItemLabel) })) } : null;
}
