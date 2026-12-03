import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { readBirthDate } from "@/lib/customer-birthday";
import { geocodeAddress } from "@/lib/geo";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const birthdaysOnly = searchParams.get("birthdays") === "1";
  const [customers, birthdays] = await Promise.all([
    birthdaysOnly ? null : query(
      `SELECT c.*, c.birth_date::text AS birth_date FROM customers c
       WHERE business_id = $1 ORDER BY updated_at DESC LIMIT 200`, [ctx.business.id],
    ),
    query(
      `SELECT id, nombre, correo, phone, contact_phone FROM customers
       WHERE business_id = $1 AND birth_date IS NOT NULL
         AND EXTRACT(MONTH FROM birth_date) = EXTRACT(MONTH FROM NOW() AT TIME ZONE 'America/Bogota')
         AND EXTRACT(DAY FROM birth_date) = EXTRACT(DAY FROM NOW() AT TIME ZONE 'America/Bogota')
       ORDER BY nombre NULLS LAST, id`, [ctx.business.id],
    ),
  ]);

  return NextResponse.json({ ...(customers ? { customers: customers.rows } : {}), birthdays: birthdays.rows });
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
  const birthDate = readBirthDate(body.birth_date);
  if (birthDate === undefined) return NextResponse.json({ error: "Revisa la fecha de cumpleaños." }, { status: 400 });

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
    `INSERT INTO customers (business_id, phone, cedula, nombre, correo, ciudad, direccion, lat, lng, birth_date, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (business_id, phone)
     DO UPDATE SET
       cedula = COALESCE(EXCLUDED.cedula, customers.cedula),
       nombre = COALESCE(EXCLUDED.nombre, customers.nombre),
       correo = COALESCE(EXCLUDED.correo, customers.correo),
       ciudad = COALESCE(EXCLUDED.ciudad, customers.ciudad),
       direccion = COALESCE(EXCLUDED.direccion, customers.direccion),
       lat = COALESCE(EXCLUDED.lat, customers.lat),
       lng = COALESCE(EXCLUDED.lng, customers.lng),
       birth_date = COALESCE(EXCLUDED.birth_date, customers.birth_date),
       updated_at = NOW()
     RETURNING *`,
    [ctx.business.id, phoneKey, cedula, nombre, correo, ciudad, direccion, lat, lng, birthDate]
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
  const birthDate = readBirthDate(body.birth_date);
  if (birthDate === undefined) return NextResponse.json({ error: "Revisa la fecha de cumpleaños." }, { status: 400 });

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
         contact_phone = CASE WHEN $17 AND phone LIKE 'web:%' THEN $6 ELSE contact_phone END,
         correo = CASE WHEN $7::boolean THEN $8 ELSE correo END,
         ciudad = CASE WHEN $9::boolean THEN $10 ELSE ciudad END,
         direccion = CASE WHEN $11::boolean THEN $12 ELSE direccion END,
         lat = COALESCE($13, lat),
         lng = COALESCE($14, lng),
         birth_date = CASE WHEN $15 THEN $16::date ELSE birth_date END,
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
      body.birth_date !== undefined,
      birthDate,
      body.phone !== undefined,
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
