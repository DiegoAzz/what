import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    "SELECT * FROM services WHERE business_id = $1 ORDER BY created_at DESC",
    [ctx.business.id]
  );
  return NextResponse.json({ services: res.rows });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (ctx.business.enable_appointments === false) {
    return NextResponse.json({ error: "Módulo de turnos no habilitado para tu plan" }, { status: 403 });
  }

  if (body.preset === "barber") {
    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/$/, "");
    const isCop = (ctx.business.currency || "COP") === "COP";

    const barberDemo = [
      {
        name: "Corte de Cabello",
        price: isCop ? 20000 : 12,
        duration_minutes: 30,
        short_desc: "Corte clásico o degradado + lavado y peinado",
        long_desc: "✂️ Corte profesional adaptado a tu estilo.\nIncluye asesoría, degradado limpio y acabado con producto.",
        image_url: `${baseUrl}/demo/servicio-turno.jpg`,
      },
      {
        name: "Corte + Barba Premium",
        price: isCop ? 32000 : 20,
        duration_minutes: 60,
        short_desc: "Corte completo + perfilado de barba con toalla caliente",
        long_desc: "💈 Paquete completo de barbería.\nIncluye corte de cabello, perfilado con navaja, toalla caliente e hidratación.",
        image_url: `${baseUrl}/demo/servicio-turno.jpg`,
      },
      {
        name: "Limpieza Facial Express",
        price: isCop ? 25000 : 15,
        duration_minutes: 30,
        short_desc: "Exfoliación, mascarilla negra e hidratación",
        long_desc: "🧖‍♂️ Renueva tu piel en 30 minutos.\nIdeal para combinar después del corte o antes de un evento.",
        image_url: `${baseUrl}/demo/servicio-turno.jpg`,
      },
    ];

    for (const item of barberDemo) {
      const existing = await query<{ id: string }>(
        "SELECT id FROM services WHERE business_id = $1 AND name = $2 LIMIT 1",
        [ctx.business.id, item.name]
      );
      if ((existing.rowCount || 0) === 0) {
        await query(
          `INSERT INTO services (business_id, name, price, duration_minutes, short_desc, long_desc, image_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            ctx.business.id,
            item.name,
            item.price,
            item.duration_minutes,
            item.short_desc.slice(0, 72),
            item.long_desc,
            item.image_url,
          ]
        );
      }
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  const name = String(body.name || "").trim();
  const price = Number(body.price || 0);
  const durationMinutes = Math.max(10, parseInt(String(body.duration_minutes || "30"), 10));
  const shortDesc = String(body.short_desc || "").trim().slice(0, 72);
  const longDesc = String(body.long_desc || "").trim();
  const imageUrl = body.image_url ? String(body.image_url).trim() : null;

  if (!name || !shortDesc || !longDesc) {
    return NextResponse.json({ error: "Completa nombre y descripciones del servicio." }, { status: 400 });
  }

  const res = await query(
    `INSERT INTO services (business_id, name, price, duration_minutes, short_desc, long_desc, image_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [ctx.business.id, name, price, durationMinutes, shortDesc, longDesc, imageUrl]
  );

  return NextResponse.json({ service: res.rows[0] }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = String(body.id || "");
  if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

  const nextName = body.name !== undefined ? String(body.name).trim() || null : null;
  const nextShort =
    body.short_desc !== undefined ? String(body.short_desc).trim().slice(0, 72) || null : null;
  const nextLong = body.long_desc !== undefined ? String(body.long_desc).trim() || null : null;

  await query(
    `UPDATE services
     SET active = COALESCE($3, active),
         name = COALESCE($4, name),
         price = COALESCE($5, price),
         duration_minutes = COALESCE($6, duration_minutes),
         short_desc = COALESCE($7, short_desc),
         long_desc = COALESCE($8, long_desc),
         image_url = CASE WHEN $9::boolean THEN $10 ELSE image_url END
     WHERE id = $1 AND business_id = $2`,
    [
      id,
      ctx.business.id,
      body.active !== undefined ? Boolean(body.active) : null,
      nextName,
      body.price !== undefined ? Number(body.price) : null,
      body.duration_minutes !== undefined
        ? Math.max(10, parseInt(String(body.duration_minutes || "30"), 10))
        : null,
      nextShort,
      nextLong,
      body.image_url !== undefined,
      body.image_url ? String(body.image_url).trim() : null,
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

  await query("DELETE FROM services WHERE id = $1 AND business_id = $2", [id, ctx.business.id]);
  return NextResponse.json({ ok: true });
}
