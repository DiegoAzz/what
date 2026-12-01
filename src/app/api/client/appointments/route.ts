import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";
import { sendWhatsAppText } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const res = await query(
    `SELECT a.*, s.name AS service_name, s.price AS service_price, s.duration_minutes
     FROM appointments a
     JOIN services s ON s.id = a.service_id
     WHERE a.business_id = $1
     ORDER BY a.appointment_date ASC, a.appointment_time ASC
     LIMIT 100`,
    [ctx.business.id]
  );

  return NextResponse.json({ appointments: res.rows });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const id = String(body.appointmentId || "");
  const status = String(body.status || "");
  if (!id || !["confirmed", "completed", "cancelled"].includes(status)) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const res = await query<{
    id: string;
    customer_phone: string;
    appointment_date: string;
    appointment_time: string;
  }>(
    `UPDATE appointments
     SET status = $3
     WHERE id = $1 AND business_id = $2
     RETURNING id, customer_phone, appointment_date::text, appointment_time`,
    [id, ctx.business.id, status]
  );

  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Turno no encontrado" }, { status: 404 });
  }

  if (status === "cancelled" && ctx.business.phone_number_id && ctx.business.access_token) {
    const appt = res.rows[0];
    await sendWhatsAppText(
      {
        phoneNumberId: ctx.business.phone_number_id,
        accessToken: ctx.business.access_token,
      },
      appt.customer_phone,
      `ℹ️ Tu turno del *${appt.appointment_date}* a las *${appt.appointment_time}* en *${ctx.business.name}* fue cancelado. Escribe *hola* si deseas agendar otro horario.`
    );
  }

  return NextResponse.json({ ok: true });
}
