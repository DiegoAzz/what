import { NextResponse } from "next/server";
import { query, seedFastFoodDemo, withTransaction } from "@/lib/db";
import type { DigitalDeliveryFields } from "@/lib/digital-delivery-server";
import { insertDigitalAsset, readDigitalProductFields, readProductPayload, removeUnusedDigitalAsset } from "@/lib/digital-product-upload";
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
    `SELECT p.*, a.filename AS delivery_filename FROM products p
     LEFT JOIN digital_assets a ON a.id = p.delivery_asset_id
     WHERE p.business_id = $1 AND p.type = ANY($2::text[]) ORDER BY p.created_at DESC`,
    [ctx.business.id, allowedTypes]
  );
  return NextResponse.json({ products: res.rows });
}

export async function POST(request: Request) {
  const payload = await readProductPayload(request);
  if (!payload) return NextResponse.json({ error: "Datos o archivo del producto inválidos." }, { status: 400 });
  const { body, file } = payload;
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
  const trackStock = type === "digital" || body.track_stock !== false;
  const shortDesc = String(body.short_desc || "").trim().slice(0, 72);
  const longDesc = String(body.long_desc || "").trim();
  const imageUrl = body.image_url ? String(body.image_url).trim() : null;
  const category = parseCategory(body.menu_category);
  if (category === false) return invalidCategory();
  const options = readProductOptions(body.order_options);
  if (!options) return invalidOptions();

  if (!name || !shortDesc || !longDesc) {
    return NextResponse.json({ error: "Completa nombre y descripciones." }, { status: 400 });
  }

  const delivery = type === "digital" ? await readDigitalProductFields(body, file) : null;
  if (delivery && "error" in delivery) return NextResponse.json({ error: delivery.error }, { status: 400 });
  const res = await withTransaction(async (client) => {
    const assetId = delivery?.asset ? await insertDigitalAsset(client, ctx.business.id, delivery.asset) : null;
    return client.query(
      `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url,
         delivery_url, menu_category, order_options, delivery_kind, delivery_asset_id, delivery_license, track_stock)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *`,
      [ctx.business.id, name, type, price, stock, shortDesc, longDesc, imageUrl, delivery?.fields.delivery_url ?? null,
        type === "fisico" ? category : null, JSON.stringify(type === "fisico" ? options : []),
        delivery?.fields.delivery_kind ?? null, assetId, delivery?.fields.delivery_license ?? null, trackStock],
    );
  });

  return NextResponse.json({ product: res.rows[0] }, { status: 201 });
}

export async function PATCH(request: Request) {
  const payload = await readProductPayload(request);
  if (!payload) return NextResponse.json({ error: "Datos o archivo del producto inválidos." }, { status: 400 });
  const { body, file } = payload;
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
  return withTransaction(async (client) => {
    const { rows: [current] } = await client.query<DigitalDeliveryFields & { type: string; stock: number }>(
      `SELECT type, stock, delivery_kind, delivery_url, delivery_asset_id, delivery_license
       FROM products WHERE id = $1 AND business_id = $2 FOR UPDATE`,
      [id, ctx.business.id],
    );
    if (!current) return NextResponse.json({ error: "Producto no encontrado." }, { status: 404 });
    if (expectedStock !== null && current.stock !== expectedStock) {
      return NextResponse.json({ error: "Las existencias cambiaron. Revisa la cantidad actual antes de guardar.", stock: current.stock }, { status: 409 });
    }
    const type = nextType ?? current.type;
    const updateDelivery = type === "fisico" || current.type !== type || body.delivery_kind !== undefined ||
      body.delivery_url !== undefined || body.delivery_license !== undefined || Boolean(file);
    const delivery = type === "digital" && updateDelivery ? await readDigitalProductFields(body, file, current) : null;
    if (delivery && "error" in delivery) return NextResponse.json({ error: delivery.error }, { status: 400 });
    const assetId = delivery?.asset ? await insertDigitalAsset(client, ctx.business.id, delivery.asset) : delivery?.fields.delivery_asset_id ?? null;
    await client.query(
      `UPDATE products
       SET name = COALESCE(NULLIF($3, ''), name),
         type = COALESCE($4, type),
         short_desc = COALESCE(NULLIF($5, ''), short_desc),
         long_desc = COALESCE(NULLIF($6, ''), long_desc),
         active = COALESCE($7, active),
         stock = COALESCE($8, stock),
         track_stock = CASE WHEN COALESCE($4, type) = 'digital' THEN TRUE ELSE COALESCE($19, track_stock) END,
         price = COALESCE($9, price),
         image_url = COALESCE($10, image_url),
         delivery_url = CASE WHEN $12 THEN $11 ELSE delivery_url END,
         delivery_kind = CASE WHEN $12 THEN $16 ELSE delivery_kind END,
         delivery_asset_id = CASE WHEN $12 THEN $17 ELSE delivery_asset_id END,
         delivery_license = CASE WHEN $12 THEN $18 ELSE delivery_license END,
         menu_category = CASE WHEN COALESCE($4, type) = 'digital' THEN NULL
                              WHEN $13 THEN $14 ELSE menu_category END,
         order_options = CASE WHEN COALESCE($4, type) = 'digital' THEN '[]'::jsonb
                              ELSE COALESCE($15::jsonb, order_options) END
       WHERE id = $1 AND business_id = $2`,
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
        delivery?.fields.delivery_url ?? null,
        updateDelivery,
        body.menu_category !== undefined,
        category,
        body.order_options !== undefined ? JSON.stringify(options) : null,
        delivery?.fields.delivery_kind ?? null,
        assetId,
        delivery?.fields.delivery_license ?? null,
        typeof body.track_stock === "boolean" ? body.track_stock : null,
      ],
    );
    if (updateDelivery && current.delivery_asset_id && current.delivery_asset_id !== assetId) {
      await removeUnusedDigitalAsset(client, current.delivery_asset_id, ctx.business.id);
    }
    return NextResponse.json({ ok: true });
  });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  await withTransaction(async (client) => {
    const { rows: [deleted] } = await client.query<{ delivery_asset_id: string | null }>(
      "DELETE FROM products WHERE id = $1 AND business_id = $2 RETURNING delivery_asset_id", [id, ctx.business.id],
    );
    if (deleted?.delivery_asset_id) await removeUnusedDigitalAsset(client, deleted.delivery_asset_id, ctx.business.id);
  });
  return NextResponse.json({ ok: true });
}
