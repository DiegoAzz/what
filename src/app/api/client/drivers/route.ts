import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { driverPhone, type DeliveryDriver } from "@/lib/delivery-drivers";
import { requireClientBusiness } from "@/lib/tenant";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function authorizedBusiness(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId");
  if (!businessId || !uuid.test(businessId)) return null;
  const ctx = await requireClientBusiness(businessId);
  return ctx?.business.id === businessId && ctx.business.enable_physical !== false ? businessId : null;
}

function forbidden() {
  return NextResponse.json({ error: "No autorizado" }, { status: 403 });
}

function invalid() {
  return NextResponse.json({ error: "Escribe un nombre y un teléfono válido para el domiciliario." }, { status: 400 });
}

function duplicate() {
  return NextResponse.json({ error: "Ya hay un domiciliario registrado con ese teléfono." }, { status: 409 });
}

function readContact(body: unknown) {
  if (!body || typeof body !== "object" || !("name" in body) || !("phone" in body)) return null;
  if (typeof body.name !== "string" || typeof body.phone !== "string") return null;
  const name = body.name.trim();
  const phone = driverPhone(body.phone);
  return name && name.length <= 80 && !name.includes("\0") && phone ? { name, phone } : null;
}

export async function GET(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  const { rows } = await query<DeliveryDriver>(
    "SELECT id, name, phone, active FROM delivery_drivers WHERE business_id = $1 ORDER BY active DESC, lower(name), id",
    [businessId]
  );
  return NextResponse.json({ drivers: rows }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  const contact = readContact(await request.json().catch(() => null));
  if (!contact) return invalid();
  const { rows: [driver] } = await query<DeliveryDriver>(
    `INSERT INTO delivery_drivers (business_id, name, phone) VALUES ($1, $2, $3)
     ON CONFLICT (business_id, replace(phone, '+', '')) DO NOTHING RETURNING id, name, phone, active`,
    [businessId, contact.name, contact.phone]
  );
  return driver ? NextResponse.json({ driver }, { status: 201 }) : duplicate();
}

export async function PATCH(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !uuid.test(body.id)) return invalid();
  const contact = readContact(body);
  const active = typeof body.active === "boolean" ? body.active : null;
  if (!contact && active === null) return invalid();
  try {
    const { rows: [driver] } = await query<DeliveryDriver>(
      `UPDATE delivery_drivers SET name = COALESCE($3, name), phone = COALESCE($4, phone), active = COALESCE($5, active)
       WHERE id = $1 AND business_id = $2 RETURNING id, name, phone, active`,
      [body.id, businessId, contact?.name ?? null, contact?.phone ?? null, active]
    );
    return driver ? NextResponse.json({ driver }) : NextResponse.json({ error: "Domiciliario no encontrado." }, { status: 404 });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return duplicate();
    throw error;
  }
}
