import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const ctx = await requireClientBusiness(new URL(request.url).searchParams.get("businessId"));
  if (!ctx || ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  const tables = await query(
    "SELECT id, name, active FROM restaurant_tables WHERE business_id = $1 ORDER BY lower(name), id",
    [ctx.business.id]
  );
  const { rows: [settings] } = await query<{ table_faq_text: string }>(
    "SELECT table_faq_text FROM businesses WHERE id = $1",
    [ctx.business.id]
  );
  return NextResponse.json({ tables: tables.rows, faq: settings?.table_faq_text ?? "" });
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null);
  const ctx = await requireClientBusiness(body?.businessId);
  if (!ctx || ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  if (typeof body?.faq !== "string" || body.faq.includes("\0") || body.faq.length > 3000) {
    return NextResponse.json({ error: "Escribe hasta 3.000 caracteres." }, { status: 400 });
  }
  const faq = body.faq.trim();
  await query("UPDATE businesses SET table_faq_text = $2 WHERE id = $1", [ctx.business.id, faq]);
  return NextResponse.json({ faq });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const ctx = await requireClientBusiness(body?.businessId);
  if (!ctx || ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 40) {
    return NextResponse.json({ error: "Escribe un nombre de mesa de hasta 40 caracteres." }, { status: 400 });
  }
  const { rows: [table] } = await query(
    `INSERT INTO restaurant_tables (business_id, name) VALUES ($1, $2)
     ON CONFLICT (business_id, lower(name)) DO NOTHING RETURNING id, name, active`,
    [ctx.business.id, name]
  );
  if (!table) return NextResponse.json({ error: "Ya existe una mesa con ese nombre." }, { status: 409 });
  return NextResponse.json({ table }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null);
  const ctx = await requireClientBusiness(body?.businessId);
  if (!ctx || ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  if (typeof body?.id !== "string" || typeof body.active !== "boolean") {
    return NextResponse.json({ error: "Datos de mesa inválidos" }, { status: 400 });
  }
  const { rows: [table] } = await query(
    `UPDATE restaurant_tables SET active = $3 WHERE id::text = $1 AND business_id = $2
     RETURNING id, name, active`,
    [body.id, ctx.business.id, body.active]
  );
  if (!table) return NextResponse.json({ error: "Mesa no encontrada" }, { status: 404 });
  return NextResponse.json({ table });
}
