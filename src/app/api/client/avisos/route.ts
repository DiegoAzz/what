import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { webPushKeys, validPushEndpoint, validPushKey } from "@/lib/web-push";
import { requireClientBusiness } from "@/lib/tenant";

const unauthorized = () => NextResponse.json({ error: "No autorizado" }, { status: 401 });

export async function GET(request: Request) {
  const ctx = await requireClientBusiness(new URL(request.url).searchParams.get("businessId"));
  if (!ctx) return unauthorized();
  return NextResponse.json({ publicKey: (await webPushKeys()).public_key });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const ctx = await requireClientBusiness(body?.businessId);
  if (!ctx) return unauthorized();
  if (!validPushEndpoint(body?.endpoint)) {
    return NextResponse.json({ error: "La suscripción del navegador no es válida." }, { status: 400 });
  }
  const params = [ctx.business.id, ctx.user.userId, body.endpoint];
  if (body.action === "status") {
    const result = await query(
      "SELECT 1 FROM panel_push_subscriptions WHERE business_id = $1 AND user_id = $2 AND endpoint = $3",
      params
    );
    return NextResponse.json({ active: Boolean(result.rowCount) });
  }
  if (body.action === "disable") {
    await query("DELETE FROM panel_push_subscriptions WHERE business_id = $1 AND user_id = $2 AND endpoint = $3", params);
    return NextResponse.json({ active: false });
  }

  if (body.action !== "enable" || !validPushKey(body.keys?.p256dh, 65) || !validPushKey(body.keys?.auth, 16)) {
    return NextResponse.json({ error: "La suscripción del navegador no es válida." }, { status: 400 });
  }
  await query(
    `INSERT INTO panel_push_subscriptions (business_id, user_id, endpoint, encryption_key, auth_key)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (business_id, endpoint) DO UPDATE SET user_id = EXCLUDED.user_id,
       encryption_key = EXCLUDED.encryption_key, auth_key = EXCLUDED.auth_key`,
    [...params, body.keys.p256dh, body.keys.auth]
  );
  return NextResponse.json({ active: true });
}
