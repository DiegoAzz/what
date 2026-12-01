import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getQueueForDate } from "@/lib/appointments";
import { getBogotaNow } from "@/lib/geo";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { dateStr: todayBogota } = getBogotaNow();
  const [res, todayQueue] = await Promise.all([
    query(
      `SELECT a.*, a.appointment_date::text AS appointment_date_str,
              COALESCE(a.source, 'whatsapp') AS source,
              s.name AS service_name, s.price AS service_price, s.duration_minutes
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.business_id = $1
       ORDER BY a.appointment_date ASC,
                CASE a.status WHEN 'serving' THEN 0 WHEN 'confirmed' THEN 1 WHEN 'absent' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END,
                a.turn_number ASC,
                a.created_at ASC
       LIMIT 120`,
      [ctx.business.id]
    ),
    getQueueForDate(ctx.business.id, ctx.business, todayBogota),
  ]);

  const queueInfo: Record<string, { ahead: number; estimatedWaitMin: number; estimatedTime: string }> = {};
  for (const w of todayQueue.waiting) {
    queueInfo[w.id] = {
      ahead: w.ahead,
      estimatedWaitMin: w.estimatedWaitMin,
      estimatedTime: w.estimatedTime,
    };
  }

  return NextResponse.json({
    appointments: res.rows,
    todayBogota,
    queueInfo,
    nextWaitMin: todayQueue.nextWaitMin,
    nextEstimatedTime: todayQueue.nextEstimatedTime,
  });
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
  if (!phone || phone.startsWith("presencial_")) return;
  const sent = await sendWhatsAppText(buildWhatsAppConfig(business), phone, text);
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, 'outbound', 'bot', 'text', $3, $4)`,
    [business.id, sessionId, text, sent.waMessageId || null]
  );
}

// Registrar turno presencial en el punto (walk-in, con o sin celular)
export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const serviceId = String(body.serviceId || "");
  const customerName = String(body.customerName || "").trim();
  const rawPhone = String(body.customerPhone || "").replace(/[^0-9]/g, "");
  const { dateStr: todayBogota } = getBogotaNow();
  const dateStr = String(body.date || todayBogota).slice(0, 10);

  if (!serviceId || !customerName) {
    return NextResponse.json(
      { error: "Selecciona el servicio e ingresa el nombre o apodo del cliente." },
      { status: 400 }
    );
  }

  if (rawPhone.length >= 7) {
    const dupRes = await query<{ turn_number: number }>(
      `SELECT turn_number FROM appointments
       WHERE business_id = $1 AND customer_phone = $2 AND appointment_date = $3
         AND status IN ('confirmed', 'serving')
       LIMIT 1`,
      [ctx.business.id, rawPhone, dateStr]
    );
    if ((dupRes.rowCount || 0) > 0) {
      return NextResponse.json(
        { error: `Ese número ya tiene el Turno #${dupRes.rows[0].turn_number} activo hoy.` },
        { status: 409 }
      );
    }
  }

  const srvRes = await query<{ id: string; name: string; duration_minutes: number }>(
    "SELECT id, name, duration_minutes FROM services WHERE id = $1 AND business_id = $2 LIMIT 1",
    [serviceId, ctx.business.id]
  );
  if (srvRes.rowCount === 0) {
    return NextResponse.json({ error: "Servicio no encontrado" }, { status: 404 });
  }
  const srv = srvRes.rows[0];

  const queueBefore = await getQueueForDate(ctx.business.id, ctx.business, dateStr);
  const finalTime = body.time ? String(body.time) : queueBefore.nextEstimatedTime;
  const phoneKey =
    rawPhone.length >= 7 ? rawPhone : `presencial_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const created = await withTransaction(async (client) => {
    const sessRes = await client.query<{ id: string }>(
      `INSERT INTO sessions (business_id, phone, contact_name, step)
       VALUES ($1, $2, $3, 'TURNO_CONFIRMADO')
       ON CONFLICT (business_id, phone)
       DO UPDATE SET contact_name = COALESCE(EXCLUDED.contact_name, sessions.contact_name), last_interaction = NOW()
       RETURNING id`,
      [ctx.business.id, phoneKey, customerName]
    );
    const sessionId = sessRes.rows[0].id;

    const nextTurnRes = await client.query<{ next_num: number }>(
      `SELECT COALESCE(MAX(turn_number), 0) + 1 AS next_num
       FROM appointments
       WHERE business_id = $1 AND appointment_date = $2`,
      [ctx.business.id, dateStr]
    );
    const turnNumber = nextTurnRes.rows[0]?.next_num || 1;

    const apptRes = await client.query<{ id: string }>(
      `INSERT INTO appointments (business_id, session_id, service_id, customer_phone, customer_name, appointment_date, appointment_time, turn_number, status, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'confirmed', 'walkin')
       RETURNING id`,
      [ctx.business.id, sessionId, srv.id, phoneKey, customerName, dateStr, finalTime, turnNumber]
    );
    return { id: apptRes.rows[0].id, sessionId, turnNumber };
  });

  if (rawPhone.length >= 7) {
    await notifyAppointmentWhatsApp(
      ctx.business,
      created.sessionId,
      phoneKey,
      `🎫 *¡Turno presencial #${created.turnNumber} registrado en ${ctx.business.name}!*\nHola ${customerName}, tu servicio *${srv.name}* (${srv.duration_minutes} min) tiene espera estimada de *~${queueBefore.nextWaitMin} min* (${finalTime}).`
    );
  }

  return NextResponse.json({
    ok: true,
    appointmentId: created.id,
    turnNumber: created.turnNumber,
  });
}

async function callNextConfirmedTurn(
  business: Parameters<typeof notifyAppointmentWhatsApp>[0] & {
    name: string;
    barbers_count?: number | null;
  },
  todayBogota: string
) {
  const barbersCount = Math.min(20, Math.max(1, Number(business.barbers_count ?? 1) || 1));
  const servingRes = await query<{ id: string }>(
    `SELECT id FROM appointments
     WHERE business_id = $1 AND appointment_date = $2 AND status = 'serving'
     ORDER BY turn_number ASC, created_at ASC`,
    [business.id, todayBogota]
  );

  // Solo finaliza el/los turnos más antiguos en silla cuando ya todos los barberos están ocupados
  if ((servingRes.rowCount ?? 0) >= barbersCount) {
    const toCompleteCount = (servingRes.rowCount ?? 0) - barbersCount + 1;
    const idsToComplete = servingRes.rows.slice(0, toCompleteCount).map((r) => r.id);
    if (idsToComplete.length > 0) {
      await query(
        `UPDATE appointments SET status = 'completed' WHERE id = ANY($1::uuid[])`,
        [idsToComplete]
      );
    }
  }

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
     ORDER BY turn_number ASC, created_at ASC
     LIMIT 2`,
    [business.id, todayBogota]
  );

  if (nextRes.rowCount === 0) {
    return { empty: true as const };
  }

  const current = nextRes.rows[0];
  await query("UPDATE appointments SET status = 'serving' WHERE id = $1", [current.id]);

  await notifyAppointmentWhatsApp(
    business,
    current.session_id,
    current.customer_phone,
    `🔔 *¡Es tu turno (#${current.turn_number}) en ${business.name}!*\nHola ${current.customer_name}, ya puedes pasar a atención (${current.appointment_time}).`
  );

  if (nextRes.rows[1]) {
    const upcoming = nextRes.rows[1];
    await notifyAppointmentWhatsApp(
      business,
      upcoming.session_id,
      upcoming.customer_phone,
      `⏳ *Prepárate ${upcoming.customer_name}:* eres el siguiente en fila en *${business.name}* (vamos en el Turno #${current.turn_number}, tu turno es el *#${upcoming.turn_number}*).`
    );
  }

  return { empty: false as const, servingTurn: current.turn_number };
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { dateStr: todayBogota } = getBogotaNow();

  // Acción: Llamar siguiente turno de hoy
  if (body.action === "call_next") {
    const res = await callNextConfirmedTurn(ctx.business, todayBogota);
    if (res.empty) return NextResponse.json({ ok: true, empty: true });
    return NextResponse.json({ ok: true, servingTurn: res.servingTurn });
  }

  const id = String(body.appointmentId || "");
  const status = String(body.status || "");
  if (!id || !["confirmed", "serving", "completed", "cancelled", "absent"].includes(status)) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  if (status === "serving") {
    const targetRes = await query<{ date_str: string }>(
      `SELECT appointment_date::text AS date_str FROM appointments WHERE id = $1 AND business_id = $2`,
      [id, ctx.business.id]
    );
    if (targetRes.rowCount === 0) {
      return NextResponse.json({ error: "Turno no encontrado" }, { status: 404 });
    }
    const targetDate = targetRes.rows[0].date_str || todayBogota;
    const barbersCount = Math.min(
      20,
      Math.max(1, Number((ctx.business as { barbers_count?: number | null }).barbers_count ?? 1) || 1)
    );
    const activeServingRes = await query<{ id: string }>(
      `SELECT id FROM appointments
       WHERE business_id = $1 AND appointment_date = $2 AND status = 'serving' AND id <> $3`,
      [ctx.business.id, targetDate, id]
    );
    const activeCount = activeServingRes.rowCount ?? 0;
    if (activeCount >= barbersCount) {
      return NextResponse.json(
        {
          error:
            barbersCount === 1
              ? "Ya hay 1 turno en silla. Finalízalo antes de atender otro (o configura más barberos en Agenda)."
              : `Ya están ocupados los ${barbersCount} barberos en silla. Finaliza uno antes de pasar otro turno.`,
        },
        { status: 409 }
      );
    }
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
  } else if (status === "absent") {
    await notifyAppointmentWhatsApp(
      ctx.business,
      appt.session_id,
      appt.customer_phone,
      `⏳ *Llamamos tu Turno #${appt.turn_number} en ${ctx.business.name}*, pero no estabas presente en el punto.\nContinuamos atendiendo al siguiente en espera; cuando llegues avísanos para reincorporarte.`
    );
    if (body.advanceNext) {
      const nextCall = await callNextConfirmedTurn(ctx.business, todayBogota);
      return NextResponse.json({
        ok: true,
        servingTurn: nextCall.empty ? null : nextCall.servingTurn,
      });
    }
  } else if (status === "cancelled") {
    await notifyAppointmentWhatsApp(
      ctx.business,
      appt.session_id,
      appt.customer_phone,
      `ℹ️ Tu turno *#${appt.turn_number}* del *${appt.appointment_date}* (${appt.appointment_time}) en *${ctx.business.name}* fue cancelado. Escribe *hola* si deseas tomar otro.`
    );
  }

  return NextResponse.json({ ok: true });
}
