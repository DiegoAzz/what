import webPush from "web-push";
import { query } from "./db";
import { receiptReviewUrl } from "./payment-review-link";

export function validPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    const host = url.hostname;
    return url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hash && (
      host === "fcm.googleapis.com" || host === "android.googleapis.com" ||
      host === "push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com")
    );
  } catch {
    return false;
  }
}

export async function panelPushKeys() {
  const read = () => query<{ public_key: string; private_key: string }>(
    "SELECT public_key, private_key FROM panel_push_keys WHERE id = 1"
  );
  const existing = (await read()).rows[0];
  if (existing) return existing;
  const { publicKey, privateKey } = webPush.generateVAPIDKeys();
  await query(
    "INSERT INTO panel_push_keys (id, public_key, private_key) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING",
    [publicKey, privateKey]
  );
  return (await read()).rows[0];
}

export async function linkOrderReceipt(businessId: string, orderId: string, receiptId: string) {
  const params = [businessId, orderId, receiptId];
  const inserted = await query(
    `INSERT INTO order_receipt_alerts (order_id, receipt_id)
       SELECT o.id, r.id FROM orders o JOIN storefront_receipts r ON r.session_id = o.session_id
       WHERE o.business_id = $1 AND o.id = $2 AND r.id = $3
       ON CONFLICT (order_id) DO NOTHING`,
    params
  );
  if (inserted.rowCount) return true;
  await query(
    `UPDATE order_receipt_alerts a SET receipt_id = r.id
     FROM orders o JOIN storefront_receipts r ON r.session_id = o.session_id
     WHERE a.order_id = o.id AND o.business_id = $1 AND o.id = $2 AND r.id = $3`,
    params
  );
  return false;
}

export async function notifyOrderReceipt(businessId: string, orderId: string) {
  const url = receiptReviewUrl(orderId, businessId);
  if (!url) return;
  await sendPanelPush(businessId, {
    title: "Nuevo pedido con comprobante",
    body: `Pedido #${orderId.slice(0, 8).toUpperCase()} · Toca para revisar.`,
    url,
    tag: `receipt-${orderId}`,
  });
}

export async function notifyOrderCreated(businessId: string, orderId: string, tableName?: string) {
  const params = new URLSearchParams({ businessId, tab: "orders", orderId });
  await sendPanelPush(businessId, {
    title: tableName ? "Nuevo pedido en mesa" : "Nuevo pedido recibido",
    body: `Pedido #${orderId.slice(0, 8).toUpperCase()}${tableName ? ` · ${tableName}` : ""} · Toca para revisarlo.`,
    url: `/dashboard?${params}`,
    tag: `order-${orderId}`,
  });
}

export async function notifyTableQuestion(businessId: string, sessionId: string, tableName: string) {
  const params = new URLSearchParams({ businessId, tab: "inbox", sessionId });
  await sendPanelPush(businessId, {
    title: "Pregunta desde una mesa",
    body: `${tableName} · Toca para responder.`,
    url: `/dashboard?${params}`,
    tag: `table-chat-${sessionId}`,
  });
}

export function advisorInboxPath(businessId: string, sessionId: string) {
  return `/dashboard?${new URLSearchParams({ businessId, tab: "inbox", sessionId })}`;
}

export async function notifyAdvisorWaiting(businessId: string, sessionId: string) {
  await sendPanelPush(businessId, {
    title: "Un cliente pidió hablar con un asesor",
    body: "Abre Inbox en Vivo para responderle.",
    url: advisorInboxPath(businessId, sessionId),
    tag: `advisor-${sessionId}`,
  });
}

export async function notifyAdvisorMessage(businessId: string, sessionId: string) {
  await sendPanelPush(businessId, {
    title: "Mensaje pendiente de respuesta",
    body: "Un cliente escribió al asesor. Toca para responder en Inbox en Vivo.",
    url: advisorInboxPath(businessId, sessionId),
    tag: `advisor-message-${sessionId}`,
  });
}

export async function sendPanelPush(businessId: string, notice: { title: string; body: string; url: string; tag: string }, ttl = 86400) {
  const { rows } = await query<{ endpoint: string; encryption_key: string; auth_key: string }>(
    `SELECT p.endpoint, p.encryption_key, p.auth_key
     FROM panel_push_subscriptions p JOIN businesses b ON b.id = p.business_id
     JOIN users u ON u.id = p.user_id
     WHERE b.id = $1 AND (b.owner_id = u.id OR u.role = 'superadmin')`,
    [businessId]
  );
  if (!rows.length) return;
  const keys = await panelPushKeys();
  const payload = JSON.stringify(notice);
  await Promise.all(rows.map(async (device) => {
    if (!validPushEndpoint(device.endpoint)) return;
    try {
      await webPush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.encryption_key, auth: device.auth_key } },
        payload,
        {
          TTL: ttl,
          urgency: "high",
          timeout: 5000,
          vapidDetails: {
            subject: "https://what.appzplay.online",
            publicKey: keys.public_key,
            privateKey: keys.private_key,
          },
        }
      );
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await query("DELETE FROM panel_push_subscriptions WHERE business_id = $1 AND endpoint = $2", [businessId, device.endpoint]);
      } else {
        console.error("[Aviso del panel] Error de Web Push", statusCode ?? "conexión");
      }
    }
  }));
}
