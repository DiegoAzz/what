import { query } from "./db";
import type { OrderFulfillment } from "./order-fulfillment";
import { orderReadyNotice } from "./order-ready";
import { sendWebPush, validPushEndpoint, webPushKeys, type PushDevice } from "./web-push";

export async function notifyOrderReady(orderId: string, fulfillment: OrderFulfillment | null) {
  const devices = await query<PushDevice & { expires_at: Date }>(
    `DELETE FROM order_ready_push_subscriptions WHERE order_id = $1
     RETURNING endpoint, encryption_key, auth_key, expires_at`,
    [orderId],
  );
  const now = Date.now();
  const active = devices.rows.filter((device) => validPushEndpoint(device.endpoint) &&
    new Date(device.expires_at).getTime() > now);
  if (!active.length) return;

  const keys = await webPushKeys();
  const payload = JSON.stringify({
    kind: "order-ready",
    orderId,
    title: `¡Pedido #${orderId.slice(0, 8).toUpperCase()} listo!`,
    body: orderReadyNotice(fulfillment),
  });
  const topic = orderId.replace(/-/g, "");
  await Promise.all(active.map(async (device) => {
    try {
      await sendWebPush(device, keys, payload, 900, topic);
    } catch (failure) {
      const status = (failure as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return;
      if (!status || status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 750));
        try {
          await sendWebPush(device, keys, payload, 900, topic);
          return;
        } catch (retryFailure) {
          const retryStatus = (retryFailure as { statusCode?: number }).statusCode;
          if (retryStatus === 404 || retryStatus === 410) return;
        }
      }
      console.error("[Aviso de pedido listo] Error de Web Push", status ?? "conexión");
    }
  }));
}
