import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";
import { tableIdPattern } from "@/lib/restaurant-table";
import { storefrontEmail, validStorefrontPassword } from "@/lib/storefront-credentials";
import { isStaffModule } from "@/lib/staff-modules";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const denied = () => NextResponse.json({ error: "No tienes permiso para gestionar el equipo." }, { status: 403, ...privateResponse });

async function businessFor(request: Request) {
  const requested = new URL(request.url).searchParams.get("businessId");
  if (requested && !tableIdPattern.test(requested)) return null;
  const ctx = await requireClientBusiness(requested);
  return ctx?.business.enable_physical && !ctx.business.demo_profile && (!requested || requested === ctx.business.id) ? ctx.business : null;
}

export async function GET(request: Request) {
  const business = await businessFor(request);
  if (!business) return denied();
  const [staff, drivers] = await Promise.all([
    query(`SELECT u.id, u.name, u.email, s.active, s.module FROM restaurant_staff s JOIN users u ON u.id = s.user_id
           WHERE s.business_id = $1 ORDER BY lower(u.name), u.id`, [business.id]),
    query(`SELECT d.id, d.name FROM delivery_drivers d WHERE d.business_id = $1 AND d.active
             AND NOT EXISTS (SELECT 1 FROM restaurant_staff s WHERE s.driver_id = d.id) ORDER BY lower(d.name), d.id`, [business.id]),
  ]);
  return NextResponse.json({ staff: staff.rows, drivers: drivers.rows }, privateResponse);
}

export async function POST(request: Request) {
  const business = await businessFor(request);
  if (!business) return denied();
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  const email = storefrontEmail(body?.email);
  const password: unknown = body?.password;
  const selectedModule: unknown = body?.module ?? "waiter";
  const driverId: unknown = body?.driverId;
  if (!name || name.length > 80 || /\p{Cc}/u.test(name) || !email || !validStorefrontPassword(password)) {
    return NextResponse.json({ error: "Ingresa un nombre, un correo válido y una contraseña de al menos 8 caracteres." }, { status: 400, ...privateResponse });
  }
  if (!isStaffModule(selectedModule) || (selectedModule === "driver" && (typeof driverId !== "string" || !tableIdPattern.test(driverId)))) {
    return NextResponse.json({ error: "Elige el módulo y, para reparto, un domiciliario registrado." }, { status: 400, ...privateResponse });
  }
  const hash = await bcrypt.hash(password, 12);
  const created = await withTransaction(async (client) => {
    const assignedDriver = selectedModule === "driver" ? driverId : null;
    if (assignedDriver) {
      const driver = await client.query(
        "SELECT id FROM delivery_drivers WHERE id = $1 AND business_id = $2 AND active FOR NO KEY UPDATE", [assignedDriver, business.id],
      );
      const member = await client.query("SELECT 1 FROM restaurant_staff WHERE driver_id = $1", [assignedDriver]);
      if (!driver.rowCount || member.rowCount) return { error: "Ese domiciliario ya tiene acceso o dejó de estar disponible." } as const;
    }
    const { rows: [user] } = await client.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'staff')
       ON CONFLICT (email) DO NOTHING RETURNING id`, [name, email, hash],
    );
    if (!user) return { error: "Ese correo ya tiene una cuenta. Usa el correo de otra persona del equipo." } as const;
    await client.query("INSERT INTO restaurant_staff (user_id, business_id, module, driver_id) VALUES ($1, $2, $3, $4)",
      [user.id, business.id, selectedModule, assignedDriver]);
    return { staff: { id: user.id, name, email, module: selectedModule, active: true } } as const;
  });
  return NextResponse.json(created, { status: created.error ? 409 : 201, ...privateResponse });
}

export async function PATCH(request: Request) {
  const business = await businessFor(request);
  if (!business) return denied();
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !tableIdPattern.test(body.id) || typeof body.active !== "boolean") {
    return NextResponse.json({ error: "Revisa los datos del acceso." }, { status: 400, ...privateResponse });
  }
  const result = await query("UPDATE restaurant_staff SET active = $3 WHERE user_id = $1 AND business_id = $2", [body.id, business.id, body.active]);
  return result.rowCount ? NextResponse.json({ ok: true }, privateResponse)
    : NextResponse.json({ error: "No se encontró ese acceso." }, { status: 404, ...privateResponse });
}
