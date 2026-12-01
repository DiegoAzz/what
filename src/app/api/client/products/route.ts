import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";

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
    const isCop = (ctx.business.currency || "COP") === "COP";

    const fastFoodDemo = [
      {
        name: "Perro Especial Julio",
        type: "fisico",
        price: isCop ? 18000 : 16.0,
        stock: 50,
        short_desc: "Salchicha americana, tocineta, queso fundido, ripio y salsas",
        long_desc: "🌭 Nuestro perro caliente estrella.\nIncluye: salchicha americana a la plancha, doble queso mozzarella, tocineta crocante, cebolla caramelizada, papas ripio y salsas de la casa.",
        image_url: `${baseUrl}/demo/perro-especial.jpg`,
      },
      {
        name: "Perro Sencillo Clásico",
        type: "fisico",
        price: isCop ? 12000 : 10.0,
        stock: 60,
        short_desc: "Pan artesanal, salchicha, queso rallado, ripio y salsas",
        long_desc: "🌭 El clásico de siempre para calmar el antojo.\nPan suave caliente, salchicha tradicional, queso costeño/mozzarella, papita ripio y salsas al gusto.",
        image_url: `${baseUrl}/demo/perro-sencillo.jpg`,
      },
      {
        name: "Hamburguesa Doble Carne",
        type: "fisico",
        price: isCop ? 26000 : 22.0,
        stock: 35,
        short_desc: "2 carnes 150g, doble cheddar, tocineta, vegetales y papas",
        long_desc: "🍔 Doble carne artesanal a la parrilla con queso cheddar derretido, tocineta ahumada, lechuga, tomate, salsa especial y porción de papas francesas.",
        image_url: `${baseUrl}/demo/hamburguesa-doble.jpg`,
      },
      {
        name: "Salchipapa Mixta Grande",
        type: "fisico",
        price: isCop ? 28000 : 24.0,
        stock: 40,
        short_desc: "Papas crujientes, salchicha, pollo desmechado, carne y queso",
        long_desc: "🍟 Para compartir o comer bien.\nBase grande de papas a la francesa, salchicha picada, pollo desmechado, trozos de carne, maíz tierno y gratinado de queso.",
        image_url: `${baseUrl}/demo/salchipapa-mixta.jpg`,
      },
      {
        name: "Combo Perro + Papas + Gaseosa",
        type: "fisico",
        price: isCop ? 23000 : 19.5,
        stock: 45,
        short_desc: "Perro Especial + porción de papas + bebida 400ml fría",
        long_desc: "🥤 ¡El combo más pedido!\nLleva 1 Perro Especial Julio + papas a la francesa medianas + gaseosa 400ml bien fría.",
        image_url: `${baseUrl}/demo/combo-perro.jpg`,
      },
    ];

    for (const item of fastFoodDemo) {
      const existing = await query<{ id: string }>(
        "SELECT id FROM products WHERE business_id = $1 AND name = $2 LIMIT 1",
        [ctx.business.id, item.name]
      );
      if ((existing.rowCount || 0) > 0) {
        await query(
          "UPDATE products SET image_url = COALESCE(NULLIF(image_url, ''), $2) WHERE id = $1",
          [existing.rows[0].id, item.image_url]
        );
      } else {
        await query(
          `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL)`,
          [
            ctx.business.id,
            item.name,
            item.type,
            item.price,
            item.stock,
            item.short_desc.slice(0, 72),
            item.long_desc,
            item.image_url,
          ]
        );
      }
    }
    return NextResponse.json({ ok: true, count: fastFoodDemo.length }, { status: 201 });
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

  if (!name || !shortDesc || !longDesc) {
    return NextResponse.json({ error: "Completa nombre y descripciones." }, { status: 400 });
  }

  const res = await query(
    `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [ctx.business.id, name, type, price, stock, shortDesc, longDesc, imageUrl, deliveryUrl]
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

  await query(
    `UPDATE products
     SET name = COALESCE(NULLIF($3, ''), name),
         type = COALESCE($4, type),
         short_desc = COALESCE(NULLIF($5, ''), short_desc),
         long_desc = COALESCE(NULLIF($6, ''), long_desc),
         active = COALESCE($7, active),
         stock = COALESCE($8, stock),
         price = COALESCE($9, price),
         image_url = COALESCE($10, image_url),
         delivery_url = COALESCE($11, delivery_url)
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
      body.delivery_url !== undefined ? body.delivery_url || null : null,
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
