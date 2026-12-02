import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { fulfillOrderPaid } from "@/lib/funnel";
import { requireClientBusiness } from "@/lib/tenant";
import { isStorefrontPhone } from "@/lib/storefront-channel";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    `SELECT o.*, p.name AS product_name, a.receipt_id, (a.receipt_id IS NOT NULL) AS has_receipt
     FROM orders o
     JOIN products p ON p.id = o.product_id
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
  if (!orderId || !status) return NextResponse.json({ error: "Datos incompletos" }, { status: 400 });

  const ownRes = await query<{
    id: string;
    session_id: string;
    customer_phone: string;
    type: "digital" | "fisico";
    product_id: string;
  }>(
    "SELECT id, session_id, customer_phone, type, product_id FROM orders WHERE id = $1 AND business_id = $2",
    [orderId, ctx.business.id]
  );
  if (ownRes.rowCount === 0) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const ord = ownRes.rows[0];

  const webOrder = isStorefrontPhone(ord.customer_phone);
  const waConfig = buildWhatsAppConfig(ctx.business, webOrder);

  if (status === "paid") {
    const simulated = Boolean(waConfig.dryRun);
    const result = await fulfillOrderPaid(orderId, simulated);
    return NextResponse.json({ ...result, simulated, webOrder });
  }

  if (["pending", "preparing", "on_the_way", "shipped", "delivered", "cancelled"].includes(status)) {
    const driverName = body.driverName !== undefined ? String(body.driverName).trim() || null : null;
    const driverPhone =
      body.driverPhone !== undefined ? String(body.driverPhone).trim() || null : null;

    const updated = await query(
      `UPDATE orders
       SET status = $2,
           status_updated_at = NOW(),
           driver_name = COALESCE($3, driver_name),
           driver_phone = COALESCE($4, driver_phone)
       WHERE id = $1 AND (
         $2 NOT IN ('preparing', 'on_the_way', 'shipped', 'delivered') OR status <> 'pending'
         OR payment_method IS NULL OR payment_method = 'cash'
       )`,
      [orderId, status, driverName, driverPhone]
    );
    if (!updated.rowCount) {
      return NextResponse.json({ error: "Confirma el pago antes de avanzar el pedido." }, { status: 409 });
    }

    const shortId = orderId.slice(0, 8).toUpperCase();
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    const trackLine =
      ord.type === "fisico" && ctx.business.delivery_tracking_enabled !== false
        ? `\n\n📍 Sigue tu pedido en vivo:\n${appBase}/pedido/${orderId}`
        : "";

    let notifyMsg = "";
    if (status === "preparing") {
      notifyMsg = `🍳 *Pedido #${shortId} en preparación*\nEn *${ctx.business.name}* ya estamos preparando tu pedido. Te avisamos apenas salga el domiciliario.${trackLine}`;
    } else if (status === "on_the_way" || status === "shipped") {
      const driverPart = driverName
        ? `\nDomiciliario: *${driverName}*${driverPhone ? ` (${driverPhone})` : ""}`
        : "";
      notifyMsg = `🛵 *¡Tu pedido #${shortId} va en camino!*\nSalió de *${ctx.business.name}* hacia tu dirección.${driverPart}${trackLine}`;
    } else if (status === "delivered") {
      notifyMsg = `✅ *¡Pedido #${shortId} entregado!*\nGracias por pedir en *${ctx.business.name}*. ¡Que lo disfrutes!`;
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
