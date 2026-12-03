import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { awaitingOrderReady, orderTrackingIdPattern } from "@/lib/order-ready";
import { validPushEndpoint, validPushKey, webPushKeys } from "@/lib/web-push";

type Context = { params: Promise<{ id: string }> };
const trackedOrder = `SELECT o.status FROM orders o JOIN businesses b ON b.id = o.business_id
  WHERE o.id = $1 AND o.type = 'fisico'
    AND (b.demo_profile IS NULL OR (b.subscription_status = 'trial' AND b.expires_at > NOW()))`;
const responseOptions = { headers: { "Cache-Control": "private, no-store" } };
const unavailable = () => NextResponse.json({ error: "Pedido no disponible." }, { status: 404 });
const invalid = () => NextResponse.json({ error: "La suscripción del celular no es válida." }, { status: 400 });

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!orderTrackingIdPattern.test(id)) return unavailable();
  const { rows: [order] } = await query<{ status: string }>(trackedOrder, [id]);
  if (!order) return unavailable();
  if (!awaitingOrderReady(order.status)) return NextResponse.json({ ready: order.status === "ready" }, responseOptions);
  return NextResponse.json({ publicKey: (await webPushKeys()).public_key }, responseOptions);
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!orderTrackingIdPattern.test(id)) return unavailable();
  if (Number(request.headers.get("content-length")) > 4096) return invalid();
  const body = await request.json().catch(() => null);
  if (!validPushEndpoint(body?.endpoint)) return invalid();
  const { action, endpoint } = body;
  if (action === "status") {
    const result = await query(
      `SELECT 1 FROM order_ready_push_subscriptions
       WHERE order_id = $1 AND endpoint = $2 AND expires_at > NOW()`,
      [id, endpoint],
    );
    return NextResponse.json({ active: Boolean(result.rowCount) }, responseOptions);
  }
  if (action === "disable") {
    await query("DELETE FROM order_ready_push_subscriptions WHERE order_id = $1 AND endpoint = $2", [id, endpoint]);
    return NextResponse.json({ active: false }, responseOptions);
  }
  if (action !== "enable" || !validPushKey(body.keys?.p256dh, 65) || !validPushKey(body.keys?.auth, 16)) return invalid();

  const result = await withTransaction(async (client) => {
    const { rows: [order] } = await client.query<{ status: string }>(`${trackedOrder} FOR UPDATE OF o`, [id]);
    if (!order) return "missing" as const;
    if (!awaitingOrderReady(order.status)) return order.status === "ready" ? "ready" as const : "closed" as const;
    const inserted = await client.query(
      `INSERT INTO order_ready_push_subscriptions (order_id, endpoint, encryption_key, auth_key, expires_at)
       SELECT $1, $2, $3, $4, NOW() + INTERVAL '7 days'
       WHERE (SELECT COUNT(*) FROM order_ready_push_subscriptions WHERE order_id = $1 AND expires_at > NOW() AND endpoint <> $2) < 8
       ON CONFLICT (order_id, endpoint) DO UPDATE SET encryption_key = EXCLUDED.encryption_key,
         auth_key = EXCLUDED.auth_key, expires_at = EXCLUDED.expires_at`,
      [id, endpoint, body.keys.p256dh, body.keys.auth],
    );
    return inserted.rowCount ? "active" as const : "limit" as const;
  });
  if (result === "missing") return unavailable();
  if (result === "limit") return NextResponse.json({ error: "Este pedido ya tiene avisos activados en varios dispositivos." }, { status: 409 });
  if (result === "active") after(async () => {
    await query("DELETE FROM order_ready_push_subscriptions WHERE expires_at <= NOW()")
      .catch(() => console.error("[Aviso de pedido listo] Error al retirar suscripciones vencidas"));
  });
  return NextResponse.json({ active: result === "active", ready: result === "ready" }, responseOptions);
}
