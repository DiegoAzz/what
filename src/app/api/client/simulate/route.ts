import { NextResponse } from "next/server";
import { processInboundMessage } from "@/lib/funnel";
import { requireClientBusiness } from "@/lib/tenant";

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const result = await processInboundMessage(ctx.business, {
    fromPhone: String(body.fromPhone || "573000000000"),
    contactName: "Cliente Demo",
    textBody: body.textBody ? String(body.textBody) : undefined,
    interactiveId: body.interactiveId ? String(body.interactiveId) : undefined,
    dryRun: true,
  });

  return NextResponse.json(result);
}
