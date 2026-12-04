import { NextResponse } from "next/server";
import { tableIdPattern } from "@/lib/restaurant-table";
import { tableMenuGet, tableMenuPost } from "@/lib/table-menu-response";
import { parseStaffDraft, saveStaffDraft } from "@/lib/staff-table-draft-server";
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

export async function PUT(request: Request, { params }: Context) {
  const ctx = await diningContext(request);
  if (!ctx) return denied();
  const { id } = await params;
  const headers = { "Cache-Control": "private, no-store" };
  if (!tableIdPattern.test(id) || !request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 40000) {
    return NextResponse.json({ error: "Revisa los datos del borrador." }, { status: 400, headers });
  }
  const state = parseStaffDraft(await request.json().catch(() => null));
  if (!state) return NextResponse.json({ error: "Revisa los datos del borrador." }, { status: 400, headers });
  const saved = await saveStaffDraft(id, ctx.business.id, ctx.user.userId, state);
  if (saved === null) return NextResponse.json({ error: "Esta mesa ya no está disponible." }, { status: 404, headers });
  if (!saved) return NextResponse.json({ error: "Hay un borrador más reciente. Actualiza para retomarlo." }, { status: 409, headers });
  return NextResponse.json({ ok: true }, { headers });
}
