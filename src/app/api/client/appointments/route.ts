import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getBogotaNow } from "@/lib/geo";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { dateStr: todayBogota } = getBogotaNow();
  const res = await query(
    `SELECT a.*, a.appointment_date::text AS appointment_date_str, s.name AS service_name, s.price AS service_price, s.duration_minutes
     FROM appointments a
     JOIN services s ON s.id = a.service_id
     WHERE a.business_id = $1
     ORDER BY a.appointment_date ASC, a.turn_number ASC, a.appointment_time ASC
     LIMIT 100`,
    [ctx.business.id]
  );

  return NextResponse.json({ appointments: res.rows, todayBogota });
}

async function notifyAppointmentWhatsApp(
  business: {
    id: string;
    messaging_provider?: string | null;
    phone_number_id: string | null;
    access_token: string | null;
    twilio_account_sid?: string | null;
    twilio_auth_token?: string | null;
    twilio_whatsapp_from?: string | null;
  },
  sessionId: string,
  phone: string,
  text: string
) {
  const sent = await sendWhatsAppText(buildWhatsAppConfig(business), phone, text);
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, 'outbound', 'bot', 'text', $3, $4)`,
    [business.id, sessionId, text, sent.waMessageId || null]
  );
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { dateStr: todayBogota } = getBogotaNow();

  // Acción: Llamar siguiente turno de hoy
  if (body.action === "call_next") {
    await query(
      `UPDATE appointments SET status = 'completed'
       WHERE business_id = $1 AND appointment_date = $2 AND status = 'serving'`,
      [ctx.business.id, todayBogota]
    );

    const nextRes = await query<{
      id: string;
      session_id: string;
      customer_phone: string;
      customer_name: string;
      turn_number: number;
      appointment_time: string;
    }>(
      `SELECT id, session_id, customer_phone, customer_name, turn_number, appointment_time
       FROM appointments
       WHERE business_id = $1 AND appointment_date = $2 AND status = 'confirmed'
       ORDER BY turn_number ASC, appointment_time ASC
       LIMIT 2`,
      [ctx.business.id, todayBogota]
    );

    if (nextRes.rowCount === 0) {
      return NextResponse.json({ ok: true, empty: true });
    }

    const current = nextRes.rows[0];
    await query("UPDATE appointments SET status = 'serving' WHERE id = $1", [current.id]);

    await notifyAppointmentWhatsApp(
      ctx.business,
      current.session_id,
      current.customer_phone,
      `🔔 *¡Es tu turno (#${current.turn_number}) en ${ctx.business.name}!*\nHola ${current.customer_name}, ya puedes pasar a atención (cita ${current.appointment_time}).`
    );

    // Avisar al siguiente en fila si existe
    if (nextRes.rows[1]) {
      const upcoming = nextRes.rows[1];
      await notifyAppointmentWhatsApp(
        ctx.business,
        upcoming.session_id,
        upcoming.customer_phone,
        `⏳ *Prepárate ${upcoming.customer_name}:* eres el siguiente en fila en *${ctx.business.name}* (vamos en el Turno #${current.turn_number}, tu turno es el *#${upcoming.turn_number}*).`
      );
    }

    return NextResponse.json({ ok: true, servingTurn: current.turn_number });
  }

  const id = String(body.appointmentId || "");
  const status = String(body.status || "");
  if (!id || !["confirmed", "serving", "completed", "cancelled"].includes(status)) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  if (status === "serving") {
    await query(
      `UPDATE appointments SET status = 'completed'
       WHERE business_id = $1 AND appointment_date = $2 AND status = 'serving'`,
      [ctx.business.id, todayBogota]
    );
  }

  const res = await query<{
    id: string;
    session_id: string;
    customer_phone: string;
    customer_name: string;
    turn_number: number;
    appointment_date: string;
    appointment_time: string;
  }>(
    `UPDATE appointments
     SET status = $3
     WHERE id = $1 AND business_id = $2
     RETURNING id, session_id, customer_phone, customer_name, turn_number, appointment_date::text, appointment_time`,
    [id, ctx.business.id, status]
  );

  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Turno no encontrado" }, { status: 404 });
  }

  const appt = res.rows[0];
  if (status === "serving") {
    await notifyAppointmentWhatsApp(
      ctx.business,
      appt.session_id,
      appt.customer_phone,
      `🔔 *¡Es tu turno (#${appt.turn_number}) en ${ctx.business.name}!*\nHola ${appt.customer_name}, ya puedes pasar a atención.`
    );
  } else if (status === "cancelled") {
    await notifyAppointmentWhatsApp(
      ctx.business,
      appt.session_id,
      appt.customer_phone,
      `ℹ️ Tu turno *#${appt.turn_number}* del *${appt.appointment_date}* a las *${appt.appointment_time}* en *${ctx.business.name}* fue cancelado. Escribe *hola* si deseas agendar otro horario.`
    );
  }

  return NextResponse.json({ ok: true });
}
