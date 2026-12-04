import { after } from "next/server";
import { query } from "./db";
import type { BusinessRow } from "./funnel";
import { isLocalFulfillment, orderCompletedLabel, type OrderFulfillment } from "./order-fulfillment";
import { notifyOrderReady } from "./order-ready-push";
import { isStorefrontPhone } from "./storefront-channel";
import { buildWhatsAppConfig, sendWhatsAppText } from "./whatsapp";

export type OrderStatusContact = {
  id: string;
  session_id: string;
  customer_phone: string;
  type: "digital" | "fisico";
  fulfillment_mode: OrderFulfillment | null;
};

export async function notifyOrderStatus(business: BusinessRow, order: OrderStatusContact, status: string, delivery?: {
  driver_name: string | null; driver_phone: string | null; reassigned: boolean;
}) {
  const shortId = order.id.slice(0, 8).toUpperCase();
  const local = isLocalFulfillment(order.fulfillment_mode);
  const pickup = order.fulfillment_mode === "pickup";
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
  const track = order.type === "fisico" && (local || business.delivery_tracking_enabled !== false)
    ? `\n\n📍 Sigue tu pedido en vivo:\n${appBase}/pedido/${order.id}` : "";

  let message = "";
  if (status === "preparing") {
    const next = pickup ? "Te avisamos cuando puedas pasar a recogerlo."
      : local ? "Te avisamos cuando esté listo en el local." : "Te avisamos apenas salga el domiciliario.";
    message = `🍳 *Pedido #${shortId} en preparación*\nEn *${business.name}* ya estamos preparando tu pedido. ${next}${track}`;
  } else if (status === "ready") {
    message = pickup
      ? `📦 *¡Tu pedido #${shortId} está listo para recoger!*\nPuedes pasar por *${business.name}*.${business.store_address ? `\n📍 ${business.store_address}` : ""}${track}`
      : local ? `🍽️ *¡Tu pedido #${shortId} está listo en el local!*\nEstá listo para servir en *${business.name}*.${track}`
        : `📦 *Tu pedido #${shortId} está listo para despacho.*\nTe avisaremos cuando salga el domiciliario.${track}`;
  } else if (status === "on_the_way" || status === "shipped") {
    const driver = delivery?.driver_name
      ? `\nDomiciliario: *${delivery.driver_name}*${delivery.driver_phone ? ` (${delivery.driver_phone})` : ""}` : "";
    const update = delivery?.reassigned ? "Cambiamos el domiciliario de tu pedido." : `Salió de *${business.name}* hacia tu dirección.`;
    message = `🛵 *¡Tu pedido #${shortId} va en camino!*\n${update}${driver}${track}`;
  } else if (status === "delivered") {
    message = `✅ *¡Pedido #${shortId} ${orderCompletedLabel(order.fulfillment_mode).toLowerCase()}!*\nGracias por pedir en *${business.name}*. ¡Que lo disfrutes!`;
  }
  if (!message) return;

  const config = buildWhatsAppConfig(business, isStorefrontPhone(order.customer_phone));
  const insertMessage = `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, 'outbound', 'bot', 'text', $3, $4) RETURNING id`;
  if (status === "ready") {
    after(async () => {
      await notifyOrderReady(order.id, order.fulfillment_mode)
        .catch(() => console.error("[Aviso de pedido listo] No se pudo enviar el aviso"));
    });
    const stored = await query<{ id: string }>(insertMessage, [business.id, order.session_id, message, null]).catch(() => {
      console.error("[Aviso de pedido listo] No se pudo registrar el mensaje del pedido");
      return null;
    });
    if (!config.dryRun) after(async () => {
      const sent = await sendWhatsAppText(config, order.customer_phone, message);
      if (sent.waMessageId && stored?.rows[0]) {
        await query("UPDATE messages SET wa_message_id = $2 WHERE id = $1", [stored.rows[0].id, sent.waMessageId]);
      }
    });
  } else {
    const sent = await sendWhatsAppText(config, order.customer_phone, message);
    await query(insertMessage, [business.id, order.session_id, message, sent.waMessageId || null]);
  }
}
