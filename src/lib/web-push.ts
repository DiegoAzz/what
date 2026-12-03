import webPush from "web-push";
import { query } from "./db";

type PushKeys = { public_key: string; private_key: string };
export type PushDevice = { endpoint: string; encryption_key: string; auth_key: string };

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

export function validPushKey(value: unknown, bytes: number): value is string {
  return typeof value === "string" && value.length <= 100 && /^[A-Za-z0-9_-]+$/.test(value) &&
    Buffer.from(value, "base64url").length === bytes;
}

export async function webPushKeys() {
  const read = () => query<PushKeys>("SELECT public_key, private_key FROM panel_push_keys WHERE id = 1");
  const existing = (await read()).rows[0];
  if (existing) return existing;
  const { publicKey, privateKey } = webPush.generateVAPIDKeys();
  await query(
    "INSERT INTO panel_push_keys (id, public_key, private_key) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING",
    [publicKey, privateKey],
  );
  return (await read()).rows[0];
}

export function sendWebPush(device: PushDevice, keys: PushKeys, payload: string, ttl: number, topic?: string) {
  return webPush.sendNotification(
    { endpoint: device.endpoint, keys: { p256dh: device.encryption_key, auth: device.auth_key } },
    payload,
    {
      TTL: ttl, topic, urgency: "high", timeout: 5000,
      vapidDetails: {
        subject: "https://what.appzplay.online",
        publicKey: keys.public_key,
        privateKey: keys.private_key,
      },
    },
  );
}
