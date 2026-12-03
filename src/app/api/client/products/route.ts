import { NextResponse } from "next/server";
import { query, seedFastFoodDemo } from "@/lib/db";
import { fastFoodDemoItems } from "@/lib/fast-food-demo";
import { maxMenuCategoryLength } from "@/lib/menu-categories";
import { maxOptionNameLength, maxProductOptions, readProductOptions } from "@/lib/product-options";
import { requireClientBusiness } from "@/lib/tenant";

function parseCategory(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return false;
  const category = value.trim().replace(/\s+/g, " ");
  return category.length <= maxMenuCategoryLength ? category || null : false;
}

function invalidCategory() {
  return NextResponse.json({ error: `Escribe una categoría de hasta ${maxMenuCategoryLength} caracteres.` }, { status: 400 });
}

function invalidOptions() {
  return NextResponse.json({ error: `Configura hasta ${maxProductOptions} opciones con nombres distintos de hasta ${maxOptionNameLength} caracteres y precios válidos.` }, { status: 400 });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const allowedTypes: string[] = [];
  if (ctx.business.enable_digital !== false) allowedTypes.push("digital");
  if (ctx.business.enable_physical !== false) allowedTypes.push("fisico");
  if (allowedTypes.length === 0) {
    return NextResponse.json({ products: [] });
  }

  const res = await query(
    "SELECT * FROM products WHERE business_id = $1 AND type = ANY($2::text[]) ORDER BY created_at DESC",
    [ctx.business.id, allowedTypes]
  );
  return NextResponse.json({ products: res.rows });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  if (body.preset === "fastfood") {
    if (ctx.business.enable_physical === false) {
      return NextResponse.json({ error: "Módulo de productos físicos no habilitado" }, { status: 403 });
    }
    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/$/, "");
    const added = await seedFastFoodDemo(ctx.business.id, baseUrl);
    return NextResponse.json({ ok: true, count: fastFoodDemoItems.length, added }, { status: 201 });
  }

  const name = String(body.name || "").trim();
  const type = body.type === "fisico" ? "fisico" : "digital";
  if (type === "fisico" && ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "Módulo de productos físicos no habilitado" }, { status: 403 });
  }
  if (type === "digital" && ctx.business.enable_digital === false) {
    return NextResponse.json({ error: "Módulo de productos digitales no habilitado" }, { status: 403 });
  }
  const price = Number(body.price || 0);
  const stock = type === "digital" ? 999 : Math.max(0, parseInt(String(body.stock || "0"), 10));
  const shortDesc = String(body.short_desc || "").trim().slice(0, 72);
  const longDesc = String(body.long_desc || "").trim();
  const imageUrl = body.image_url ? String(body.image_url).trim() : null;
  const deliveryUrl = type === "digital" ? String(body.delivery_url || "").trim() : null;
  const category = parseCategory(body.menu_category);
  if (category === false) return invalidCategory();
  const options = readProductOptions(body.order_options);
  if (!options) return invalidOptions();

  if (!name || !shortDesc || !longDesc) {
    return NextResponse.json({ error: "Completa nombre y descripciones." }, { status: 400 });
  }

  const res = await query(
    `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url, menu_category, order_options)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [ctx.business.id, name, type, price, stock, shortDesc, longDesc, imageUrl, deliveryUrl, type === "fisico" ? category : null, JSON.stringify(type === "fisico" ? options : [])]
  );

  return NextResponse.json({ product: res.rows[0] }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  const nextType =
    body.type !== undefined ? (body.type === "fisico" ? "fisico" : "digital") : null;
  if (nextType === "fisico" && ctx.business.enable_physical === false) {
    return NextResponse.json({ error: "Módulo de productos físicos no habilitado" }, { status: 403 });
  }
  if (nextType === "digital" && ctx.business.enable_digital === false) {
    return NextResponse.json({ error: "Módulo de productos digitales no habilitado" }, { status: 403 });
  }

  const nextName = body.name !== undefined ? String(body.name || "").trim() : null;
  const nextShortDesc =
    body.short_desc !== undefined ? String(body.short_desc || "").trim().slice(0, 72) : null;
  const nextLongDesc = body.long_desc !== undefined ? String(body.long_desc || "").trim() : null;
  const nextStock =
    nextType === "digital"
      ? 999
      : body.stock !== undefined
      ? Math.max(0, parseInt(String(body.stock || "0"), 10) || 0)
      : null;

  const expectedStock = Number.isInteger(body.expectedStock) ? body.expectedStock : null;
  const category = parseCategory(body.menu_category);
  if (category === false) return invalidCategory();
  const options = readProductOptions(body.order_options);
  if (!options) return invalidOptions();
  const updated = await query(
    `UPDATE products
     SET name = COALESCE(NULLIF($3, ''), name),
         type = COALESCE($4, type),
         short_desc = COALESCE(NULLIF($5, ''), short_desc),
         long_desc = COALESCE(NULLIF($6, ''), long_desc),
         active = COALESCE($7, active),
         stock = COALESCE($8, stock),
         price = COALESCE($9, price),
         image_url = COALESCE($10, image_url),
         delivery_url = COALESCE($11, delivery_url),
         menu_category = CASE WHEN COALESCE($4, type) = 'digital' THEN NULL
                              WHEN $13 THEN $14 ELSE menu_category END,
         order_options = CASE WHEN COALESCE($4, type) = 'digital' THEN '[]'::jsonb
                              ELSE COALESCE($15::jsonb, order_options) END
     WHERE id = $1 AND business_id = $2 AND ($12::integer IS NULL OR stock = $12)`,
    [
      id,
      ctx.business.id,
      nextName,
      nextType,
      nextShortDesc,
      nextLongDesc,
      body.active !== undefined ? Boolean(body.active) : null,
      nextStock,
      body.price !== undefined ? Number(body.price) : null,
      body.image_url !== undefined ? body.image_url || null : null,
      body.delivery_url !== undefined ? body.delivery_url || null : null,
      expectedStock,
      body.menu_category !== undefined,
      category,
      body.order_options !== undefined ? JSON.stringify(options) : null,
    ]
  );
  if (!updated.rowCount && expectedStock !== null) {
    const { rows: [current] } = await query<{ stock: number }>(
      "SELECT stock FROM products WHERE id = $1 AND business_id = $2", [id, ctx.business.id]
    );
    if (!current) return NextResponse.json({ error: "Producto no encontrado." }, { status: 404 });
    return NextResponse.json({ error: "Las existencias cambiaron. Revisa la cantidad actual antes de guardar.", stock: current.stock }, { status: 409 });
  }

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
