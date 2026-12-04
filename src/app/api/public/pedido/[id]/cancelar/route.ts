import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { customerCancellationAllowed, customerOwnsTrackedOrder, restoreReservedTableStock } from "@/lib/order-customer-cancellation";
import type { OrderItem } from "@/lib/order-items";
import { orderTrackingIdPattern } from "@/lib/order-ready";
import { advanceTableRound, lockTableBill, tableBillParticipant } from "@/lib/table-bills-server";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const unavailable = () => NextResponse.json({ error: "Pedido no disponible." }, { status: 404, ...privateResponse });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!orderTrackingIdPattern.test(id)) return unavailable();
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Formato de confirmación inválido." }, { status: 415, ...privateResponse });
  }
  const { rows: [owner] } = await query<{ id: string; business_id: string; customer_phone: string; table_request_id: string | null; is_table_bill: boolean }>(
    `SELECT o.id, o.business_id, o.customer_phone, o.table_request_id, o.is_table_bill
     FROM orders o JOIN businesses b ON b.id = o.business_id
     WHERE o.id = $1 AND o.type = 'fisico'
       AND (b.demo_profile IS NULL OR (b.subscription_status = 'trial' AND b.expires_at > NOW()))`, [id],
  );
  if (!owner) return unavailable();
  if (owner.is_table_bill) {
    const body = await request.json().catch(() => null);
    const roundId = await tableBillParticipant(id, owner.business_id);
    if (!roundId || (body?.roundId !== undefined && body.roundId !== roundId)) return unavailable();
    const cancelled = await withTransaction(async (client) => {
      const bill = await lockTableBill(client, owner.business_id, id);
      return bill && advanceTableRound(client, owner.business_id, bill, roundId, "cancelled", true);
    });
    return cancelled ? NextResponse.json({ ok: true }, privateResponse)
      : NextResponse.json({ error: "Ya no puedes cancelar esta tanda desde aquí. Contacta al negocio." }, { status: 409, ...privateResponse });
  }
  if (!await customerOwnsTrackedOrder(owner)) return unavailable();

  const cancelled = await withTransaction(async (client) => {
    const { rows: [current] } = await client.query<{ status: string }>(
      "SELECT status FROM orders WHERE id = $1 AND customer_phone = $2 FOR UPDATE",
      [id, owner.customer_phone],
    );
    if (!current) return false;
    if (current.status === "cancelled") return true;
    const { rows: [order] } = await client.query<{ items: OrderItem[]; restaurant_table_id: string | null; session_id: string }>(
      `UPDATE orders o SET status = 'cancelled', status_updated_at = NOW(),
         panel_reviewed_at = CASE WHEN panel_alert_at IS NOT NULL THEN COALESCE(panel_reviewed_at, NOW()) ELSE panel_reviewed_at END
       WHERE o.id = $1 AND ${customerCancellationAllowed}
       RETURNING o.items, o.restaurant_table_id, o.session_id`, [id],
    );
    if (!order) return false;
    await client.query("DELETE FROM order_ready_push_subscriptions WHERE order_id = $1", [id]);
    if (order.restaurant_table_id) await restoreReservedTableStock(client, owner.business_id, order.items);
    await client.query(
      `UPDATE sessions SET step = 'INICIO', captured_data = captured_data - '_options' - '_menu', last_interaction = NOW()
       WHERE id = $1 AND step = 'ESPERANDO_PAGO'
         AND $2 = (SELECT id FROM orders WHERE session_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1)`,
      [order.session_id, id],
    );
    return true;
  });
  return cancelled ? NextResponse.json({ ok: true }, privateResponse)
    : NextResponse.json({ error: "Ya no puedes cancelar este pedido desde aquí. Contacta al negocio para revisar el cambio." }, { status: 409, ...privateResponse });
}
