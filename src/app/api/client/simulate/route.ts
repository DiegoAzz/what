import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { processInboundMessage } from "@/lib/funnel";
import { requireClientBusiness } from "@/lib/tenant";

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const phone = String(body.fromPhone || "573009998877");
  const contactName = body.contactName ? String(body.contactName).slice(0, 60) : "Cliente Demo";

  if (body.resetSession) {
    await query("DELETE FROM sessions WHERE business_id = $1 AND phone = $2", [
      ctx.business.id,
      phone,
    ]);
  }

  const result = await processInboundMessage(ctx.business, {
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
  });

  const [sessionRes, pendingOrderRes] = await Promise.all([
    query<{ step: string }>(
      "SELECT step FROM sessions WHERE business_id = $1 AND phone = $2 LIMIT 1",
      [ctx.business.id, phone]
    ),
    query<{ id: string }>(
      `SELECT id FROM orders
       WHERE business_id = $1 AND customer_phone = $2 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
      [ctx.business.id, phone]
    ),
  ]);

  return NextResponse.json({
    ...result,
    currentStep: sessionRes.rows[0]?.step || "INICIO",
    pendingOrderId: pendingOrderRes.rows[0]?.id || null,
  });
}
