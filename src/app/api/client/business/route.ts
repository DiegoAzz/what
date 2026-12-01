import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isValidCurrency } from "@/lib/currency";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { business } = ctx;
  return NextResponse.json({
    business: {
      id: business.id,
      name: business.name,
      phone_number_id: business.phone_number_id,
      has_access_token: Boolean(business.access_token),
      alert_phone: business.alert_phone,
      subscription_status: business.subscription_status,
      expires_at: business.expires_at,
      welcome_message: business.welcome_message,
      faq_text: business.faq_text,
      human_handoff_text: business.human_handoff_text,
      currency: business.currency || "COP",
      shipping_cost: Number(business.shipping_cost),
      payment_instructions: business.payment_instructions,
      verify_token: process.env.META_VERIFY_TOKEN || "what_appzplay_verify_2026",
    },
  });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const nextCurrency =
    body.currency && isValidCurrency(String(body.currency)) ? String(body.currency) : null;

  await query(
    `UPDATE businesses
     SET name = COALESCE($2, name),
         welcome_message = COALESCE($3, welcome_message),
         faq_text = COALESCE($4, faq_text),
         human_handoff_text = COALESCE($5, human_handoff_text),
         shipping_cost = COALESCE($6, shipping_cost),
         alert_phone = COALESCE($7, alert_phone),
         payment_instructions = COALESCE($8, payment_instructions),
         currency = COALESCE($9, currency)
     WHERE id = $1`,
    [
      ctx.business.id,
      body.name ?? null,
      body.welcome_message ?? null,
      body.faq_text ?? null,
      body.human_handoff_text ?? null,
      body.shipping_cost !== undefined ? Number(body.shipping_cost) : null,
      body.alert_phone ?? null,
      body.payment_instructions ?? null,
      nextCurrency,
    ]
  );

  return NextResponse.json({ ok: true });
}
