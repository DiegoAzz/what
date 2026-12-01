import { NextResponse } from "next/server";
import { fulfillOrderPaid } from "@/lib/funnel";

export async function POST(request: Request) {
  try {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (webhookSecret) {
      const provided = request.headers.get("x-webhook-secret");
      if (provided !== webhookSecret) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const body = await request.json();
    const orderId = String(body.orderId || "");
    if (!orderId) {
      return NextResponse.json({ error: "orderId requerido" }, { status: 400 });
    }

    const result = await fulfillOrderPaid(orderId, Boolean(body.dryRun));
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error procesando pago" },
      { status: 400 }
    );
  }
}
