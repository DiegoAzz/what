import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { fulfillOrderPaid } from "@/lib/funnel";
import { isLocalFulfillment, orderCompletedLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import type { OrderItem } from "@/lib/order-items";
import { requireClientBusiness } from "@/lib/tenant";
import { isStorefrontPhone } from "@/lib/storefront-channel";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    `SELECT o.*, p.name AS product_name, t.name AS table_name, a.receipt_id, (a.receipt_id IS NOT NULL) AS has_receipt
     FROM orders o
     JOIN products p ON p.id = o.product_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     LEFT JOIN order_receipt_alerts a ON a.order_id = o.id
     WHERE o.business_id = $1
     ORDER BY o.created_at DESC
     LIMIT 100`,
    [ctx.business.id]
  );

  return NextResponse.json({ orders: res.rows });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const orderId = String(body.orderId || "");
  const status = String(body.status || "");
  if (!uuid.test(orderId) || !status) return NextResponse.json({ error: "Datos del pedido inválidos." }, { status: 400 });

  const ownRes = await query<{
    id: string;
    session_id: string;
    customer_phone: string;
    status: string;
    type: "digital" | "fisico";
    fulfillment_mode: OrderFulfillment | null;
    restaurant_table_id: string | null;
  }>(
    "SELECT id, session_id, customer_phone, status, type, fulfillment_mode, restaurant_table_id FROM orders WHERE id = $1 AND business_id = $2",
    [orderId, ctx.business.id]
  );
  if (ownRes.rowCount === 0) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const ord = ownRes.rows[0];
  const local = isLocalFulfillment(ord.fulfillment_mode);
  const pickup = ord.fulfillment_mode === "pickup";
  const driverId: unknown = body.driverId ?? null;
  if (driverId !== null && (typeof driverId !== "string" || !uuid.test(driverId) ||
    status !== "on_the_way" || local || ord.type !== "fisico")) {
    return NextResponse.json({ error: "Solo puedes asignar un domiciliario a un pedido a domicilio." }, { status: 400 });
  }

  const webOrder = isStorefrontPhone(ord.customer_phone);
  const waConfig = buildWhatsAppConfig(ctx.business, webOrder);

  if (status === "paid") {
    const simulated = Boolean(waConfig.dryRun);
    const result = await fulfillOrderPaid(orderId, simulated);
    return NextResponse.json({ simulated, ...result, webOrder });
  }

  if (status === "cancelled" && ord.restaurant_table_id) {
    const cancelled = await withTransaction(async (client) => {
      const { rows: [order] } = await client.query<{ items: OrderItem[] }>(
        `UPDATE orders SET status = 'cancelled', status_updated_at = NOW()
         WHERE id = $1 AND restaurant_table_id IS NOT NULL AND status = 'pending' AND paid_at IS NULL
         RETURNING items`,
        [orderId]
      );
      if (!order) return false;
      for (const item of [...order.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        await client.query("UPDATE products SET stock = stock + $2 WHERE id = $1 AND business_id = $3", [
          item.productId, item.quantity, ctx.business.id,
        ]);
      }
      return true;
    });
    return cancelled
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Solo puedes cancelar un pedido de mesa pendiente y sin cobrar." }, { status: 409 });
  }

  if (["pending", "preparing", "ready", "on_the_way", "shipped", "delivered", "cancelled"].includes(status)) {
    const driverName = body.driverName !== undefined ? String(body.driverName).trim() || null : null;
    const driverPhone =
      body.driverPhone !== undefined ? String(body.driverPhone).trim() || null : null;

    const { rows: [updated] } = await query<{ driver_name: string | null; driver_phone: string | null }>(
      `WITH selected_driver AS (
         SELECT name, phone FROM delivery_drivers WHERE id = $5 AND business_id = $6 AND active FOR SHARE
       )
       UPDATE orders
       SET status = $2,
           status_updated_at = NOW(),
           delivery_driver_id = COALESCE($5, delivery_driver_id),
           driver_name = COALESCE((SELECT name FROM selected_driver), $3, driver_name),
           driver_phone = COALESCE((SELECT phone FROM selected_driver), $4, driver_phone)
       WHERE id = $1 AND business_id = $6
         AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM selected_driver))
         AND ($2 <> 'on_the_way' OR status IN ('pending', 'paid', 'preparing') OR (
           $5::uuid IS NOT NULL AND status IN ('on_the_way', 'shipped') AND delivery_driver_id IS DISTINCT FROM $5
         ))
         AND CASE
         WHEN fulfillment_mode IN ('dine_in', 'pickup') THEN CASE $2
           WHEN 'preparing' THEN status = 'paid' OR (status = 'pending' AND (payment_method = 'cash' OR restaurant_table_id IS NOT NULL))
           WHEN 'ready' THEN status = 'preparing'
           WHEN 'delivered' THEN status = 'ready'
           WHEN 'cancelled' THEN status NOT IN ('delivered', 'cancelled')
           ELSE FALSE
         END
         ELSE $2 <> 'ready' AND (
           $2 NOT IN ('preparing', 'on_the_way', 'shipped', 'delivered') OR status <> 'pending'
           OR payment_method IS NULL OR payment_method = 'cash'
         )
       END RETURNING driver_name, driver_phone`,
      [orderId, status, local ? null : driverName, local ? null : driverPhone, driverId, ctx.business.id]
    );
    if (!updated) {
      const error = local || status === "ready"
        ? "Este cambio no está disponible para el estado o la modalidad del pedido."
        : status === "on_the_way" ? "Revisa el estado del pedido y que el domiciliario elegido siga activo."
          : "Confirma el pago antes de avanzar el pedido.";
      return NextResponse.json({ error }, { status: 409 });
    }

    const shortId = orderId.slice(0, 8).toUpperCase();
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    const trackLine =
      ord.type === "fisico" && (local || ctx.business.delivery_tracking_enabled !== false)
        ? `\n\n📍 Sigue tu pedido en vivo:\n${appBase}/pedido/${orderId}`
        : "";

    let notifyMsg = "";
    if (status === "preparing") {
      const nextUpdate = pickup ? "Te avisamos cuando puedas pasar a recogerlo."
        : local ? "Te avisamos cuando esté listo en el local." : "Te avisamos apenas salga el domiciliario.";
      notifyMsg = `🍳 *Pedido #${shortId} en preparación*\nEn *${ctx.business.name}* ya estamos preparando tu pedido. ${nextUpdate}${trackLine}`;
    } else if (status === "ready") {
      notifyMsg = pickup
        ? `📦 *¡Tu pedido #${shortId} está listo para recoger!*\nPuedes pasar por *${ctx.business.name}*.${ctx.business.store_address ? `\n📍 ${ctx.business.store_address}` : ""}${trackLine}`
        : `🍽️ *¡Tu pedido #${shortId} está listo en el local!*\nEstá listo para servir en *${ctx.business.name}*.${trackLine}`;
    } else if (status === "on_the_way" || status === "shipped") {
      const driverPart = updated.driver_name
        ? `\nDomiciliario: *${updated.driver_name}*${updated.driver_phone ? ` (${updated.driver_phone})` : ""}`
        : "";
      const routeUpdate = driverId && (ord.status === "on_the_way" || ord.status === "shipped")
        ? "Cambiamos el domiciliario de tu pedido."
        : `Salió de *${ctx.business.name}* hacia tu dirección.`;
      notifyMsg = `🛵 *¡Tu pedido #${shortId} va en camino!*\n${routeUpdate}${driverPart}${trackLine}`;
    } else if (status === "delivered") {
      const delivered = orderCompletedLabel(ord.fulfillment_mode).toLowerCase();
      notifyMsg = `✅ *¡Pedido #${shortId} ${delivered}!*\nGracias por pedir en *${ctx.business.name}*. ¡Que lo disfrutes!`;
    }

    if (notifyMsg) {
      const sent = await sendWhatsAppText(waConfig, ord.customer_phone, notifyMsg);
      await query(
        `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
         VALUES ($1, $2, 'outbound', 'bot', 'text', $3, $4)`,
        [ctx.business.id, ord.session_id, notifyMsg, sent.waMessageId || null]
      );
    }

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
}
