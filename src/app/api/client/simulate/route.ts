import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { processInboundMessage } from "@/lib/funnel";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const phone = searchParams.get("fromPhone");
  if (!phone) return NextResponse.json({ error: "Falta el teléfono simulado" }, { status: 400 });

  const res = await query<{
    step: string;
    pending_order_id: string | null;
    confirmations: Array<{ text: string; createdAt: string; documentUrl?: string }>;
  }>(
    `SELECT s.step,
       (SELECT o.id FROM orders o
        WHERE o.session_id = s.id AND o.business_id = s.business_id AND o.status = 'pending'
        ORDER BY o.created_at DESC LIMIT 1) AS pending_order_id,
       COALESCE(
         (SELECT json_agg(json_build_object(
            'text', m.content,
            'createdAt', m.created_at,
            'documentUrl', CASE WHEN m.msg_type = 'document' THEN split_part(m.content, E'\\n', -1) END
          ) ORDER BY m.created_at, m.id)
          FROM (
            SELECT id, content, created_at, msg_type FROM messages
            WHERE business_id = s.business_id AND session_id = s.id
              AND direction = 'outbound' AND sender = 'bot' AND content LIKE $3
            ORDER BY created_at DESC, id DESC LIMIT 30
          ) m),
         '[]'::json
       ) AS confirmations
     FROM sessions s WHERE s.business_id = $1 AND s.phone = $2`,
    [ctx.business.id, phone, "✅ *¡Pago confirmado (#%"]
  );
  const thread = res.rows[0];
  return NextResponse.json({
    currentStep: thread?.step || "INICIO",
    pendingOrderId: thread?.pending_order_id ?? null,
    confirmations: thread?.confirmations ?? [],
  });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const phone = String(body.fromPhone || "573009998877");
  const contactName = body.contactName ? String(body.contactName).slice(0, 60) : "Cliente Demo";
  const cartQuantity = body.cartQuantity;
  if (cartQuantity !== undefined && (
    typeof cartQuantity !== "number" || !Number.isSafeInteger(cartQuantity) || cartQuantity < 1 ||
    typeof body.interactiveId !== "string" || !body.interactiveId.startsWith("CARRITO_SUMAR_")
  )) {
    return NextResponse.json({ error: "Elige una cantidad entera mayor que cero." }, { status: 400 });
  }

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
    cartQuantity,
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
