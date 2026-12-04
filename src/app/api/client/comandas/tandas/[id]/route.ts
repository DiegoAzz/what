import { NextResponse } from "next/server";
import { tableIdPattern } from "@/lib/restaurant-table";
import { tableMenuGet, tableMenuPost } from "@/lib/table-menu-response";
import { requireTableOrderingBusiness } from "@/lib/tenant";

type Context = { params: Promise<{ id: string }> };
const denied = () => NextResponse.json({ error: "Inicia sesión con tu cuenta del restaurante." }, { status: 403 });

async function diningContext(request: Request) {
  const requested = new URL(request.url).searchParams.get("businessId");
  if (requested && !tableIdPattern.test(requested)) return null;
  const ctx = await requireTableOrderingBusiness(requested);
  return ctx?.business.enable_physical && (!requested || requested === ctx.business.id) ? ctx : null;
}

export async function GET(request: Request, { params }: Context) {
  const ctx = await diningContext(request);
  if (!ctx) return denied();
  return tableMenuGet((await params).id, ctx.business.id);
}

export async function POST(request: Request, { params }: Context) {
  const ctx = await diningContext(request);
  if (!ctx) return denied();
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Revisa los datos de la tanda." }, { status: 400 });
  }
  return tableMenuPost((await params).id, request, { id: ctx.user.userId, name: ctx.user.name, businessId: ctx.business.id });
}
