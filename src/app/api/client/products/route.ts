import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    "SELECT * FROM products WHERE business_id = $1 ORDER BY created_at DESC",
    [ctx.business.id]
  );
  return NextResponse.json({ products: res.rows });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const name = String(body.name || "").trim();
  const type = body.type === "fisico" ? "fisico" : "digital";
  const price = Number(body.price || 0);
  const stock = type === "digital" ? 999 : Math.max(0, parseInt(String(body.stock || "0"), 10));
  const shortDesc = String(body.short_desc || "").trim().slice(0, 72);
  const longDesc = String(body.long_desc || "").trim();
  const deliveryUrl = type === "digital" ? String(body.delivery_url || "").trim() : null;

  if (!name || !shortDesc || !longDesc) {
    return NextResponse.json({ error: "Completa nombre y descripciones." }, { status: 400 });
  }

  const res = await query(
    `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, delivery_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [ctx.business.id, name, type, price, stock, shortDesc, longDesc, deliveryUrl]
  );

  return NextResponse.json({ product: res.rows[0] }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  await query(
    `UPDATE products
     SET active = COALESCE($3, active),
         stock = COALESCE($4, stock),
         price = COALESCE($5, price)
     WHERE id = $1 AND business_id = $2`,
    [
      id,
      ctx.business.id,
      body.active !== undefined ? Boolean(body.active) : null,
      body.stock !== undefined ? Number(body.stock) : null,
      body.price !== undefined ? Number(body.price) : null,
    ]
  );

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  await query("DELETE FROM products WHERE id = $1 AND business_id = $2", [id, ctx.business.id]);
  return NextResponse.json({ ok: true });
}
