import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { fulfillOrderPaid } from "@/lib/funnel";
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

    const { rows: [order] } = await query<{
      total: string;
      currency: string;
      wompi_public_key: string | null;
      wompi_events_secret: string | null;
      phone_number_id: string | null;
      access_token: string | null;
    }>(
      `SELECT o.total, b.* FROM orders o JOIN businesses b ON b.id = o.business_id
       WHERE o.id = $1 AND o.status = 'pending' AND o.paid_at IS NULL AND o.payment_ref = $2
         AND (o.payment_method IS NULL OR o.payment_method = 'wompi') AND b.wompi_enabled`,
      [orderUuid, rawRef]
    );
    if (!order) return NextResponse.json({ ok: true, ignored: "No hay un pago Wompi pendiente" });

    const eventsSecret = order.wompi_events_secret?.trim();
    if (!eventsSecret || !verifyWompiWebhookSignature(body, request.headers.get("x-event-checksum"), eventsSecret)) {
      return NextResponse.json({ error: "Firma Wompi inválida" }, { status: 401 });
    }

    if (String(tx.status || "").toUpperCase() === "APPROVED") {
      const publicKey = order.wompi_public_key?.trim();
      const txId = String(tx.id ?? "");
      if (!publicKey || !/^[\w-]{1,80}$/.test(txId)) {
        return NextResponse.json({ error: "Transacción Wompi inválida" }, { status: 400 });
      }
      const host = publicKey.startsWith("pub_test_") ? "sandbox.wompi.co" : "production.wompi.co";
      // La firma del evento puede omitir la referencia del pedido.
      const response = await fetch(`https://${host}/v1/transactions/${txId}`, {
        headers: { Authorization: `Bearer ${publicKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (!response?.ok) return NextResponse.json({ error: "No se pudo consultar la transacción en Wompi" }, { status: 503 });
      const { data: transaction } = await response.json();
      if (
        transaction?.id !== txId || transaction.status !== "APPROVED" || transaction.reference !== rawRef ||
        transaction.currency !== order.currency || transaction.amount_in_cents !== Math.round(Number(order.total) * 100)
      ) {
        return NextResponse.json({ error: "La transacción no coincide con el pedido" }, { status: 400 });
      }
      const waConfig = buildWhatsAppConfig(order);
      const result = await fulfillOrderPaid(
        orderUuid,
        Boolean(waConfig.dryRun),
        `WOMPI_${txId}`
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
