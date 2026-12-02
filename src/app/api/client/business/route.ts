import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isValidCurrency } from "@/lib/currency";
import { readInvoiceDetails } from "@/lib/invoice-details";
import { maxTransferAccountLength, transferProviders, type TransferAccounts } from "@/lib/payment-methods";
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
      slug: business.slug,
      phone_number_id: business.phone_number_id,
      has_access_token: Boolean(business.access_token),
      messaging_provider: business.messaging_provider || "meta",
      twilio_whatsapp_from: business.twilio_whatsapp_from || null,
      has_twilio_credentials: Boolean(
        business.twilio_account_sid &&
          business.twilio_auth_token &&
          business.twilio_whatsapp_from
      ),
      alert_phone: business.alert_phone,
      subscription_status: business.subscription_status,
      expires_at: business.expires_at,
      welcome_message: business.welcome_message,
      faq_text: business.faq_text,
      human_handoff_text: business.human_handoff_text,
      currency: business.currency || "COP",
      shipping_mode: business.shipping_mode || "on_delivery",
      shipping_cost: Number(business.shipping_cost),
      shipping_zones:
        business.shipping_zones || "Recoger en local=0\nZona cercana=4000\nZona lejana=7000",
      store_lat: business.store_lat ?? null,
      store_lng: business.store_lng ?? null,
      store_address: business.store_address || "",
      invoice_details: business.invoice_details ?? {},
      price_per_km: Number(business.price_per_km ?? 2000),
      min_shipping_cost: Number(business.min_shipping_cost ?? 4000),
      payment_instructions: business.payment_instructions,
      transfer_accounts: business.transfer_accounts ?? {},
      cash_on_delivery_enabled: business.cash_on_delivery_enabled ?? true,
      work_start_hour: business.work_start_hour ?? 9,
      work_end_hour: business.work_end_hour ?? 18,
      slot_interval_minutes: business.slot_interval_minutes ?? 60,
      work_days: business.work_days || "1,2,3,4,5,6",
      appointment_mode: business.appointment_mode || "queue",
      shop_status: business.shop_status || "open",
      lunch_enabled: business.lunch_enabled ?? false,
      lunch_start: business.lunch_start || "12:30",
      lunch_end: business.lunch_end || "13:30",
      closed_dates: business.closed_dates || "",
      same_day_only: business.same_day_only ?? false,
      barbers_count: Number(business.barbers_count ?? 1),
      wompi_enabled: business.wompi_enabled ?? false,
      wompi_public_key: business.wompi_public_key || "",
      has_wompi_integrity_secret: Boolean(business.wompi_integrity_secret),
      has_wompi_events_secret: Boolean(business.wompi_events_secret),
      delivery_tracking_enabled: business.delivery_tracking_enabled ?? true,
      enable_digital: business.enable_digital ?? true,
      enable_physical: business.enable_physical ?? true,
      enable_appointments: business.enable_appointments ?? false,
      verify_token: process.env.META_VERIFY_TOKEN || "what_appzplay_verify_2026",
    },
  });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const invoiceDetails = body.invoice_details === undefined ? null : readInvoiceDetails(body.invoice_details);
  if (body.invoice_details !== undefined) {
    if (body.businessId && body.businessId !== ctx.business.id) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }
    if (!invoiceDetails) {
      return NextResponse.json({ error: "Revisa los datos fiscales y de contacto del negocio." }, { status: 400 });
    }
  }

  let transferAccounts: TransferAccounts | null = null;
  if (body.transfer_accounts !== undefined) {
    const accounts = body.transfer_accounts;
    if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
      return NextResponse.json({ error: "Datos de transferencia inválidos." }, { status: 400 });
    }
    transferAccounts = {};
    for (const provider of transferProviders) {
      const details: unknown = accounts[provider];
      if (details === undefined) continue;
      if (typeof details !== "string" || details.trim().length > maxTransferAccountLength) {
        return NextResponse.json({ error: "Revisa los datos de transferencia." }, { status: 400 });
      }
      if (details.trim()) transferAccounts[provider] = details.trim();
    }
  }

  const nextCurrency =
    body.currency && isValidCurrency(String(body.currency)) ? String(body.currency) : null;
  const nextShippingMode =
    body.shipping_mode &&
    ["fixed", "on_delivery", "zones", "distance"].includes(String(body.shipping_mode))
      ? String(body.shipping_mode)
      : null;
  const nextApptMode =
    body.appointment_mode && ["queue", "slots"].includes(String(body.appointment_mode))
      ? String(body.appointment_mode)
      : null;
  const nextShopStatus =
    body.shop_status && ["open", "lunch", "paused", "closed"].includes(String(body.shop_status))
      ? String(body.shop_status)
      : null;

  await query(
    `UPDATE businesses
     SET name = COALESCE($2, name),
         welcome_message = COALESCE($3, welcome_message),
         faq_text = COALESCE($4, faq_text),
         human_handoff_text = COALESCE($5, human_handoff_text),
         shipping_cost = COALESCE($6, shipping_cost),
         alert_phone = COALESCE($7, alert_phone),
         payment_instructions = COALESCE($8, payment_instructions),
         currency = COALESCE($9, currency),
         work_start_hour = COALESCE($10, work_start_hour),
         work_end_hour = COALESCE($11, work_end_hour),
         slot_interval_minutes = COALESCE($12, slot_interval_minutes),
         work_days = COALESCE($13, work_days),
         shipping_mode = COALESCE($14, shipping_mode),
         shipping_zones = COALESCE($15, shipping_zones),
         store_lat = COALESCE($16, store_lat),
         store_lng = COALESCE($17, store_lng),
         store_address = COALESCE($18, store_address),
         price_per_km = COALESCE($19, price_per_km),
         min_shipping_cost = COALESCE($20, min_shipping_cost),
         appointment_mode = COALESCE($21, appointment_mode),
         shop_status = COALESCE($22, shop_status),
         lunch_enabled = COALESCE($23, lunch_enabled),
         lunch_start = COALESCE($24, lunch_start),
         lunch_end = COALESCE($25, lunch_end),
         closed_dates = COALESCE($26, closed_dates),
         same_day_only = COALESCE($27, same_day_only),
         wompi_enabled = COALESCE($28, wompi_enabled),
         wompi_public_key = COALESCE($29, wompi_public_key),
         wompi_integrity_secret = COALESCE($30, wompi_integrity_secret),
         wompi_events_secret = COALESCE($31, wompi_events_secret),
         delivery_tracking_enabled = COALESCE($32, delivery_tracking_enabled),
         barbers_count = COALESCE($33, barbers_count),
         cash_on_delivery_enabled = COALESCE($34, cash_on_delivery_enabled),
         transfer_accounts = COALESCE($35::jsonb, transfer_accounts),
         invoice_details = COALESCE($36::jsonb, invoice_details)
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
      body.work_start_hour !== undefined ? Number(body.work_start_hour) : null,
      body.work_end_hour !== undefined ? Number(body.work_end_hour) : null,
      body.slot_interval_minutes !== undefined ? Number(body.slot_interval_minutes) : null,
      body.work_days ?? null,
      nextShippingMode,
      body.shipping_zones ?? null,
      body.store_lat !== undefined && body.store_lat !== null ? Number(body.store_lat) : null,
      body.store_lng !== undefined && body.store_lng !== null ? Number(body.store_lng) : null,
      body.store_address ?? null,
      body.price_per_km !== undefined ? Number(body.price_per_km) : null,
      body.min_shipping_cost !== undefined ? Number(body.min_shipping_cost) : null,
      nextApptMode,
      nextShopStatus,
      body.lunch_enabled !== undefined ? Boolean(body.lunch_enabled) : null,
      body.lunch_start ?? null,
      body.lunch_end ?? null,
      body.closed_dates ?? null,
      body.same_day_only !== undefined ? Boolean(body.same_day_only) : null,
      body.wompi_enabled !== undefined ? Boolean(body.wompi_enabled) : null,
      body.wompi_public_key !== undefined ? (String(body.wompi_public_key).trim() || null) : null,
      body.wompi_integrity_secret ? String(body.wompi_integrity_secret).trim() : null,
      body.wompi_events_secret ? String(body.wompi_events_secret).trim() : null,
      body.delivery_tracking_enabled !== undefined ? Boolean(body.delivery_tracking_enabled) : null,
      body.barbers_count !== undefined
        ? Math.min(20, Math.max(1, parseInt(String(body.barbers_count || "1"), 10)))
        : null,
      typeof body.cash_on_delivery_enabled === "boolean" ? body.cash_on_delivery_enabled : null,
      transferAccounts ? JSON.stringify(transferAccounts) : null,
      invoiceDetails && JSON.stringify(invoiceDetails),
    ]
  );

  return NextResponse.json({ ok: true });
}
