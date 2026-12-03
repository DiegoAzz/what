import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { storefrontBusiness } from "@/lib/storefront-server";
import { readReservationStart, reservationEvents, type PublicTableReservation } from "@/lib/table-reservations";

type Context = { params: Promise<{ slug: string }> };
const fields = "id, status, event_type, starts_at, ends_at, party_size";
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const unavailable = () => NextResponse.json({ error: "La reserva no está disponible." }, { status: 404 });

export async function GET(request: Request, { params }: Context) {
  const { slug } = await params;
  const id = new URL(request.url).searchParams.get("solicitud") ?? "";
  if (!tableIdPattern.test(id)) return unavailable();
  const business = await storefrontBusiness(slug);
  if (!business) return unavailable();
  const { rows: [reservation] } = await query<PublicTableReservation>(
    `SELECT ${fields} FROM table_reservations WHERE business_id = $1 AND id = $2`, [business.id, id],
  );
  return reservation ? NextResponse.json({ reservation }, privateResponse) : unavailable();
}

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business?.enable_physical || business.demo_profile) return unavailable();
  if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length")) > 4096) {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const phone = typeof body?.phone === "string" && /^[+\d\s().-]+$/.test(body.phone)
    ? body.phone.replace(/\D/g, "") : "";
  const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
  const start = readReservationStart(body?.date, body?.time);
  const valid = typeof body?.id === "string" && tableIdPattern.test(body.id) && name && name.length <= 120 &&
    !/[\p{Cc}]/u.test(name) && /^[1-9]\d{6,14}$/.test(phone) && notes.length <= 500 && !notes.includes("\0") &&
    Number.isInteger(body.partySize) && body.partySize >= 1 && body.partySize <= 200 &&
    typeof body.event === "string" && Object.hasOwn(reservationEvents, body.event) && start;
  if (!valid || !start) {
    return NextResponse.json({ error: "Revisa la fecha, el celular y el número de personas." }, { status: 400 });
  }
  const values = [business.id, body.id];
  const existing = () => query<PublicTableReservation>(
    `SELECT ${fields} FROM table_reservations WHERE business_id = $1 AND id = $2`, values,
  );
  const { rows: [prior] } = await existing();
  if (prior) return NextResponse.json({ reservation: prior }, privateResponse);
  if (start.getTime() <= Date.now()) {
    return NextResponse.json({ error: "Elige una fecha y hora futuras." }, { status: 400 });
  }
  const { rows: [created] } = await query<PublicTableReservation>(
    `INSERT INTO table_reservations (business_id, id, starts_at, contact_name, contact_phone, party_size, event_type, notes)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8
     WHERE EXISTS (SELECT 1 FROM restaurant_tables WHERE business_id = $1 AND active)
     ON CONFLICT (id) DO NOTHING RETURNING ${fields}`,
    [...values, start, name, phone, body.partySize, body.event, notes],
  );
  if (created) return NextResponse.json({ reservation: created }, { ...privateResponse, status: 201 });
  const { rows: [retry] } = await existing();
  return retry ? NextResponse.json({ reservation: retry }, privateResponse) : unavailable();
}
