import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { processInboundMessage, type BusinessRow } from "@/lib/funnel";

function isBusinessBlocked(biz: BusinessRow): string | null {
  if (biz.subscription_status === "suspended") {
    return "Este chatbot está temporalmente suspendido.";
  }
  if (biz.expires_at && new Date(biz.expires_at).getTime() < Date.now()) {
    return "La suscripción demo de este negocio ha expirado.";
  }
  return null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const res = await query<BusinessRow>(
    "SELECT * FROM businesses WHERE slug = $1 AND demo_profile IS NULL LIMIT 1",
    [slug]
  );
  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }
  const biz = res.rows[0];
  const blocked = isBusinessBlocked(biz);
  if (blocked) {
    return NextResponse.json({ error: blocked }, { status: 403 });
  }

  return NextResponse.json({
    business: {
      id: biz.id,
      name: biz.name,
      slug: biz.slug,
      currency: biz.currency || "COP",
      enable_digital: biz.enable_digital,
      enable_physical: biz.enable_physical,
      enable_appointments: biz.enable_appointments,
      shipping_mode: biz.shipping_mode,
      store_lat: biz.store_lat,
      store_lng: biz.store_lng,
    },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const body = await request.json();

  const res = await query<BusinessRow>(
    "SELECT * FROM businesses WHERE slug = $1 AND demo_profile IS NULL LIMIT 1",
    [slug]
  );
  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }
  const biz = res.rows[0];
  const blocked = isBusinessBlocked(biz);
  if (blocked) {
    return NextResponse.json({ error: blocked }, { status: 403 });
  }

  const rawPhone = String(body.fromPhone || "").replace(/[^0-9]/g, "").slice(0, 20);
  const phone = rawPhone || "573990001111";
  const contactName =
    String(body.contactName || "Visitante Demo").trim().slice(0, 60) || "Visitante Demo";

  if (body.resetSession) {
    await query("DELETE FROM sessions WHERE business_id = $1 AND phone = $2", [
      biz.id,
      phone,
    ]);
  }

  const result = await processInboundMessage(biz, {
    fromPhone: phone,
    contactName,
    textBody: body.textBody ? String(body.textBody) : undefined,
    interactiveId: body.interactiveId ? String(body.interactiveId) : undefined,
    location:
      body.location && body.location.lat !== undefined && body.location.lng !== undefined
        ? {
            lat: Number(body.location.lat),
            lng: Number(body.location.lng),
            address: body.location.address ? String(body.location.address) : undefined,
          }
        : undefined,
    dryRun: true,
    publicDemo: true,
  });

  const sessionRes = await query<{ step: string }>(
    "SELECT step FROM sessions WHERE business_id = $1 AND phone = $2 LIMIT 1",
    [biz.id, phone]
  );

  return NextResponse.json({
    ...result,
    currentStep: sessionRes.rows[0]?.step || "INICIO",
  });
}
