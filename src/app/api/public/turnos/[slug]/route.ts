import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getBogotaNow } from "@/lib/geo";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const bizRes = await query<{ id: string; name: string; enable_appointments: boolean }>(
    "SELECT id, name, enable_appointments FROM businesses WHERE slug = $1 LIMIT 1",
    [slug]
  );
  if (bizRes.rowCount === 0) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }

  const biz = bizRes.rows[0];
  const { dateStr: todayBogota } = getBogotaNow();

  const apptsRes = await query<{
    turn_number: number;
    customer_name: string;
    appointment_time: string;
    status: string;
    service_name: string;
  }>(
    `SELECT a.turn_number, a.customer_name, a.appointment_time, a.status, s.name AS service_name
     FROM appointments a
     JOIN services s ON s.id = a.service_id
     WHERE a.business_id = $1
       AND a.appointment_date = $2
       AND a.status IN ('serving', 'confirmed')
     ORDER BY CASE WHEN a.status = 'serving' THEN 0 ELSE 1 END, a.turn_number ASC, a.appointment_time ASC
     LIMIT 20`,
    [biz.id, todayBogota]
  );

  // Solo mostrar primer nombre + inicial para proteger privacidad en pantalla pública
  const sanitizeName = (full: string) => {
    const parts = full.trim().split(/\s+/);
    if (parts.length <= 1) return parts[0] || "Cliente";
    return `${parts[0]} ${parts[1][0]}.`;
  };

  const rows = apptsRes.rows.map((r) => ({
    turn_number: r.turn_number,
    name: sanitizeName(r.customer_name),
    time: r.appointment_time,
    status: r.status,
    service: r.service_name,
  }));

  const current = rows.find((r) => r.status === "serving") || null;
  const waiting = rows.filter((r) => r.status === "confirmed");

  return NextResponse.json({
    businessName: biz.name,
    todayBogota,
    current,
    waiting,
  });
}
