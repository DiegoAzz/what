import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getEffectiveShopStatus, getQueueForDate, type AppointmentScheduleConfig } from "@/lib/appointments";
import { getBogotaNow } from "@/lib/geo";

interface PublicBizRow extends AppointmentScheduleConfig {
  id: string;
  name: string;
  enable_appointments: boolean;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const bizRes = await query<PublicBizRow>(
    `SELECT id, name, enable_appointments, work_start_hour, work_end_hour,
            slot_interval_minutes, work_days, appointment_mode, shop_status,
            lunch_enabled, lunch_start, lunch_end, closed_dates
     FROM businesses WHERE slug = $1 LIMIT 1`,
    [slug]
  );
  if (bizRes.rowCount === 0) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }

  const biz = bizRes.rows[0];
  const { dateStr: todayBogota } = getBogotaNow();
  const statusInfo = getEffectiveShopStatus(biz);
  const queue = await getQueueForDate(biz.id, biz, todayBogota);

  // Solo mostrar primer nombre + inicial para proteger privacidad en pantalla pública
  const sanitizeName = (full: string) => {
    const parts = full.trim().split(/\s+/);
    if (parts.length <= 1) return parts[0] || "Cliente";
    return `${parts[0]} ${parts[1][0]}.`;
  };

  return NextResponse.json({
    businessName: biz.name,
    todayBogota,
    shopStatus: statusInfo,
    appointmentMode: biz.appointment_mode || "queue",
    lunchRange: biz.lunch_enabled ? `${biz.lunch_start || "12:30"} - ${biz.lunch_end || "13:30"}` : null,
    current: queue.current
      ? {
          turn_number: queue.current.turn_number,
          name: sanitizeName(queue.current.customer_name),
          time: queue.current.appointment_time,
          status: queue.current.status,
          service: queue.current.service_name,
          duration_minutes: queue.current.duration_minutes,
          source: queue.current.source || "whatsapp",
        }
      : null,
    waiting: queue.waiting.map((w) => ({
      turn_number: w.turn_number,
      name: sanitizeName(w.customer_name),
      time: w.estimatedTime,
      estimatedWaitMin: w.estimatedWaitMin,
      status: w.status,
      service: w.service_name,
      duration_minutes: w.duration_minutes,
      source: w.source || "whatsapp",
    })),
  });
}
