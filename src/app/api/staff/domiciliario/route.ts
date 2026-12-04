import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { driverPhone } from "@/lib/delivery-drivers";
import { notifyOrderStatus, type OrderStatusContact } from "@/lib/order-status-notification";
import { tableIdPattern } from "@/lib/restaurant-table";
import type { DriverDelivery } from "@/lib/staff-orders";
import { requireStaffModule } from "@/lib/tenant";

const headers = { "Cache-Control": "private, no-store" };
const denied = () => NextResponse.json({ error: "Acceso exclusivo de reparto." }, { status: 403, headers });
const assigned = `o.business_id = $1 AND o.delivery_driver_id = $2 AND o.type = 'fisico'
  AND COALESCE(o.fulfillment_mode, 'delivery') = 'delivery' AND o.status IN ('on_the_way', 'shipped')`;

export async function GET() {
  const ctx = await requireStaffModule("driver");
  if (!ctx?.business.driverId) return denied();
  const { rows } = await query<DriverDelivery>(
    `SELECT o.id, o.customer_data->>'nombre' AS name, o.customer_data->>'direccion' AS address, o.customer_data->>'ciudad' AS city,
            COALESCE(NULLIF(o.customer_data->>'telefono', ''), o.customer_phone) AS phone, o.total,
            COALESCE(o.currency, $3, 'COP') AS currency, (o.payment_method IS NOT DISTINCT FROM 'cash' AND o.paid_at IS NULL) AS "cashDue"
     FROM orders o WHERE ${assigned} ORDER BY o.status_updated_at, o.id`,
    [ctx.business.id, ctx.business.driverId, ctx.business.currency],
  );
  return NextResponse.json({ deliveries: rows.map((entry) => ({
    ...entry, phone: entry.phone ? driverPhone(entry.phone) : null, total: entry.cashDue ? entry.total : "0",
  })) }, { headers });
}

export async function POST(request: Request) {
  const ctx = await requireStaffModule("driver");
  if (!ctx?.business.driverId) return denied();
  const body = request.headers.get("content-type")?.startsWith("application/json") ? await request.json().catch(() => null) : null;
  if (typeof body?.orderId !== "string" || !tableIdPattern.test(body.orderId)) {
    return NextResponse.json({ error: "Revisa la entrega." }, { status: 400, headers });
  }
  const { rows: [order] } = await query<OrderStatusContact>(
    `UPDATE orders o SET status = 'delivered', status_updated_at = NOW() WHERE ${assigned} AND o.id = $3
     RETURNING o.id, o.session_id, o.customer_phone, o.type, o.fulfillment_mode`,
    [ctx.business.id, ctx.business.driverId, body.orderId],
  );
  if (!order) return NextResponse.json({ error: "Esta entrega cambió o ya no está asignada a tu cuenta." }, { status: 409, headers });
  await notifyOrderStatus(ctx.business, order, "delivered").catch(() => console.error("[Reparto] No se pudo enviar el aviso"));
  return NextResponse.json({ ok: true }, { headers });
}
