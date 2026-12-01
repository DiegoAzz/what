import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { BusinessRow, fulfillOrderPaid } from "@/lib/funnel";
import { buildWhatsAppConfig } from "@/lib/whatsapp";
import { verifyWompiWebhookSignature } from "@/lib/wompi";

export async function GET() {
  return NextResponse.json({ ok: true, provider: "wompi" });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const event = String(body.event || "");
    const tx = body.data?.transaction;

    if (event !== "transaction.updated" || !tx) {
      return NextResponse.json({ ok: true, ignored: "Evento no relevante" });
    }

    const rawRef = String(tx.reference || "").trim();
    const orderUuid = rawRef.replace(/^ORD_/i, "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderUuid)) {
      return NextResponse.json({ ok: true, ignored: "Referencia no pertenece a un pedido" });
    }

    const ordRes = await query<{ id: string; business_id: string }>(
      "SELECT id, business_id FROM orders WHERE id = $1 LIMIT 1",
      [orderUuid]
    );
    if (ordRes.rowCount === 0) {
      return NextResponse.json({ ok: true, ignored: "Pedido no encontrado" });
    }

    const bizRes = await query<BusinessRow>(
      "SELECT * FROM businesses WHERE id = $1 LIMIT 1",
      [ordRes.rows[0].business_id]
    );
    const business = bizRes.rows[0];
    if (!business) {
      return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
    }

    const eventsSecret = (business.wompi_events_secret || "").trim();
    if (eventsSecret) {
      const headerChecksum = request.headers.get("x-event-checksum");
      const valid = verifyWompiWebhookSignature(body, headerChecksum, eventsSecret);
      if (!valid) {
        return NextResponse.json({ error: "Firma Wompi inválida" }, { status: 401 });
      }
    }

    if (String(tx.status || "").toUpperCase() === "APPROVED") {
      const waConfig = buildWhatsAppConfig(business);
      const result = await fulfillOrderPaid(
        orderUuid,
        Boolean(waConfig.dryRun),
        tx.id ? `WOMPI_${String(tx.id)}` : rawRef
      );
      return NextResponse.json({ ok: true, fulfilled: result });
    }

    return NextResponse.json({ ok: true, status: tx.status });
  } catch (err) {
    console.error("[Wompi Webhook Error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error procesando webhook Wompi" },
      { status: 400 }
    );
  }
}
