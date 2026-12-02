import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { geocodeAddress } from "@/lib/geo";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    `SELECT * FROM customers
     WHERE business_id = $1
     ORDER BY updated_at DESC
     LIMIT 200`,
    [ctx.business.id]
  );

  return NextResponse.json({ customers: res.rows });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const cedula = String(body.cedula || "").replace(/[^a-zA-Z0-9]/g, "").trim() || null;
  const nombre = String(body.nombre || "").trim();
  const rawPhone = String(body.phone || "").replace(/[^0-9]/g, "").trim();
  const correo = String(body.correo || "").trim() || null;
  const ciudad = String(body.ciudad || "").trim() || null;
  const direccion = String(body.direccion || "").trim() || null;

  if (!nombre || (!cedula && !rawPhone)) {
    return NextResponse.json(
      { error: "Nombre y al menos Cédula o Teléfono son obligatorios." },
      { status: 400 }
    );
  }

  const phoneKey = rawPhone || `ced_${cedula}`;
  let lat: number | null = null;
  let lng: number | null = null;
  if (direccion) {
    const geo = await geocodeAddress(`${direccion}, ${ciudad || ""}, Colombia`);
    if (geo) {
      lat = geo.lat;
      lng = geo.lng;
    }
  }

  const res = await query(
    `INSERT INTO customers (business_id, phone, cedula, nombre, correo, ciudad, direccion, lat, lng, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (business_id, phone)
     DO UPDATE SET
       cedula = COALESCE(EXCLUDED.cedula, customers.cedula),
       nombre = COALESCE(EXCLUDED.nombre, customers.nombre),
       correo = COALESCE(EXCLUDED.correo, customers.correo),
       ciudad = COALESCE(EXCLUDED.ciudad, customers.ciudad),
       direccion = COALESCE(EXCLUDED.direccion, customers.direccion),
       lat = COALESCE(EXCLUDED.lat, customers.lat),
       lng = COALESCE(EXCLUDED.lng, customers.lng),
       updated_at = NOW()
     RETURNING *`,
    [ctx.business.id, phoneKey, cedula, nombre, correo, ciudad, direccion, lat, lng]
  );

  return NextResponse.json({ customer: res.rows[0] }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  const cedula =
    body.cedula !== undefined
      ? String(body.cedula || "").replace(/[^a-zA-Z0-9]/g, "").trim() || null
      : null;
  const nombre = body.nombre !== undefined ? String(body.nombre).trim() || null : null;
  const rawPhone =
    body.phone !== undefined ? String(body.phone || "").replace(/[^0-9]/g, "").trim() || null : null;
  const correo = body.correo !== undefined ? String(body.correo || "").trim() || null : null;
  const ciudad = body.ciudad !== undefined ? String(body.ciudad || "").trim() || null : null;
  const direccion =
    body.direccion !== undefined ? String(body.direccion || "").trim() || null : null;

  let lat: number | null = null;
  let lng: number | null = null;
  if (direccion) {
    const geo = await geocodeAddress(`${direccion}, ${ciudad || ""}, Colombia`);
    if (geo) {
      lat = geo.lat;
      lng = geo.lng;
    }
  }

  await query(
    `UPDATE customers
     SET cedula = CASE WHEN $3::boolean THEN $4 ELSE cedula END,
         nombre = COALESCE($5, nombre),
         phone = CASE WHEN phone LIKE 'web:%' THEN phone ELSE COALESCE($6, phone) END,
         correo = CASE WHEN $7::boolean THEN $8 ELSE correo END,
         ciudad = CASE WHEN $9::boolean THEN $10 ELSE ciudad END,
         direccion = CASE WHEN $11::boolean THEN $12 ELSE direccion END,
         lat = COALESCE($13, lat),
         lng = COALESCE($14, lng),
         updated_at = NOW()
     WHERE id = $1 AND business_id = $2`,
    [
      id,
      ctx.business.id,
      body.cedula !== undefined,
      cedula,
      nombre,
      rawPhone,
      body.correo !== undefined,
      correo,
      body.ciudad !== undefined,
      ciudad,
      body.direccion !== undefined,
      direccion,
      lat,
      lng,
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

  await query("DELETE FROM customers WHERE id = $1 AND business_id = $2", [id, ctx.business.id]);
  return NextResponse.json({ ok: true });
}
