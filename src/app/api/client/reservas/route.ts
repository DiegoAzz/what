import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { reservationStatuses, type ReservationStatus, type TableReservation } from "@/lib/table-reservations";
import { requireClientBusiness } from "@/lib/tenant";

const denied = () => NextResponse.json({ error: "No autorizado." }, { status: 403 });
const pageSize = 12;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const ctx = await requireClientBusiness(params.get("businessId"));
  if (!ctx?.business.enable_physical) return denied();
  const status = params.get("status") || "";
  if (status && !Object.hasOwn(reservationStatuses, status)) {
    return NextResponse.json({ error: "Filtro de reserva inválido." }, { status: 400 });
  }
  const requested = Number(params.get("page"));
  const page = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 10000) : 1;
  const [reservations, tables] = await Promise.all([
    query<TableReservation>(
      `SELECT r.id, r.status, r.event_type, r.starts_at, r.ends_at, r.party_size, r.contact_name, r.contact_phone, r.notes,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) ORDER BY lower(t.name), t.id)
          FROM table_reservation_assignments a JOIN restaurant_tables t ON t.id = a.table_id
          WHERE a.reservation_id = r.id AND t.business_id = r.business_id), '[]'::jsonb) AS tables
       FROM table_reservations r WHERE r.business_id = $1 AND ($2 = '' OR r.status = $2)
       ORDER BY CASE WHEN r.status IN ('pending', 'confirmed') THEN 0 ELSE 1 END,
         CASE WHEN r.status IN ('pending', 'confirmed') THEN r.starts_at END,
         r.starts_at DESC, r.id LIMIT $3 OFFSET $4`,
      [ctx.business.id, status, pageSize + 1, (page - 1) * pageSize],
    ),
    query("SELECT id, name FROM restaurant_tables WHERE business_id = $1 AND active ORDER BY lower(name), id", [ctx.business.id]),
  ]);
  return NextResponse.json({ reservations: reservations.rows.slice(0, pageSize), tables: tables.rows, hasMore: reservations.rows.length > pageSize });
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null);
  const ctx = await requireClientBusiness(body?.businessId);
  if (!ctx?.business.enable_physical) return denied();
  const { id, status } = body ?? {};
  if (typeof id !== "string" || !tableIdPattern.test(id) ||
    (status !== "confirmed" && status !== "declined" && status !== "cancelled" && status !== "completed")) {
    return NextResponse.json({ error: "Datos de la reserva inválidos." }, { status: 400 });
  }
  const duration = status === "confirmed" ? body.duration : null;
  const tableIds = status === "confirmed" && Array.isArray(body.tableIds) ? body.tableIds : [];
  if (status === "confirmed" && (!Number.isInteger(duration) || duration < 30 || duration > 720 ||
      !tableIds.length || tableIds.length > 30 || tableIds.some((id: unknown) => typeof id !== "string" || !tableIdPattern.test(id)))) {
    return NextResponse.json({ error: "Selecciona las mesas y una duración de 30 minutos a 12 horas." }, { status: 400 });
  }
  const selectedTables = [...new Set<string>(tableIds.map((id: string) => id.toLowerCase()))];
  const result = await withTransaction(async (client) => {
    // Serializa la asignación y la liberación de mesas del mismo negocio.
    await client.query("SELECT id FROM businesses WHERE id = $1 FOR NO KEY UPDATE", [ctx.business.id]);
    const { rows: [reservation] } = await client.query<{ status: ReservationStatus; past: boolean }>(
      "SELECT status, starts_at <= NOW() AS past FROM table_reservations WHERE business_id = $1 AND id = $2 FOR UPDATE",
      [ctx.business.id, id],
    );
    if (!reservation) return "missing";
    const before = status === "confirmed" || status === "declined" ? "pending" : "confirmed";
    if (reservation.status !== before) return "stale";
    if (status === "confirmed") {
      if (reservation.past) return "past";
      const tables = await client.query(
        "SELECT id FROM restaurant_tables WHERE business_id = $1 AND active AND id = ANY($2::uuid[]) FOR SHARE",
        [ctx.business.id, selectedTables],
      );
      if (tables.rowCount !== selectedTables.length) return "unavailable";
      const clashes = await client.query(
        `SELECT 1 FROM table_reservation_assignments a
         JOIN table_reservations other ON other.id = a.reservation_id
         JOIN table_reservations target ON target.id = $1 AND target.business_id = other.business_id
         WHERE a.table_id = ANY($2::uuid[]) AND other.status = 'confirmed'
           AND other.starts_at < target.starts_at + $3 * INTERVAL '1 minute' AND other.ends_at > target.starts_at LIMIT 1`,
        [id, selectedTables, duration],
      );
      if (clashes.rowCount) return "overlap";
      await client.query(
        "INSERT INTO table_reservation_assignments (reservation_id, table_id) SELECT $1, unnest($2::uuid[])",
        [id, selectedTables],
      );
    }
    await client.query(
      `UPDATE table_reservations SET status = $2, ends_at = CASE WHEN $2 = 'confirmed'
       THEN starts_at + $3 * INTERVAL '1 minute' ELSE ends_at END WHERE id = $1`, [id, status, duration],
    );
    return "saved";
  });
  if (result === "missing") return NextResponse.json({ error: "Reserva no encontrada." }, { status: 404 });
  if (result === "saved") return NextResponse.json({ ok: true });
  const errors = {
    stale: "La reserva ya cambió. Actualiza la lista.",
    past: "La hora de esta reserva ya pasó.",
    unavailable: "Alguna de las mesas seleccionadas ya no está activa.",
    overlap: "Alguna mesa ya tiene una reserva en ese horario. Elige otras mesas o una duración diferente.",
  };
  return NextResponse.json({ error: errors[result] }, { status: 409 });
}
