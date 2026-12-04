import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { driverPhone } from "@/lib/delivery-drivers";
import { requireClientBusiness } from "@/lib/tenant";
import { tableIdPattern } from "@/lib/restaurant-table";
import { storefrontEmail, validStorefrontPassword } from "@/lib/storefront-credentials";
import { isStaffModule } from "@/lib/staff-modules";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const denied = () => NextResponse.json({ error: "No tienes permiso para gestionar el equipo." }, { status: 403, ...privateResponse });

class StaffAccessConflict extends Error {}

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
  const phone = typeof body?.phone === "string" ? driverPhone(body.phone) : null;
  if (!name || name.length > 80 || /\p{Cc}/u.test(name) || !email || !validStorefrontPassword(password)) {
    return NextResponse.json({ error: "Ingresa un nombre, un correo válido y una contraseña de al menos 8 caracteres." }, { status: 400, ...privateResponse });
  }
  if (!isStaffModule(selectedModule)) {
    return NextResponse.json({ error: "Elige el módulo del acceso." }, { status: 400, ...privateResponse });
  }
  const existingDriverId = selectedModule === "driver" && typeof driverId === "string" && tableIdPattern.test(driverId) ? driverId : null;
  if (selectedModule === "driver" && !existingDriverId && !phone) {
    return NextResponse.json({ error: "Escribe un número de celular válido para el domiciliario." }, { status: 400, ...privateResponse });
  }
  const hash = await bcrypt.hash(password, 12);
  try {
    const staff = await withTransaction(async (client) => {
      let assignedDriver: string | null = null;
      if (selectedModule === "driver") {
        const newDriver = existingDriverId ? undefined : (await client.query<{ id: string }>(
          `INSERT INTO delivery_drivers (business_id, name, phone) VALUES ($1, $2, $3)
           ON CONFLICT (business_id, replace(phone, '+', '')) DO NOTHING RETURNING id`, [business.id, name, phone],
        )).rows[0];
        if (newDriver) {
          assignedDriver = newDriver.id;
        } else {
          const { rows: [driver] } = await client.query<{ id: string; active: boolean }>(
            `SELECT id, active FROM delivery_drivers
             WHERE business_id = $1 AND ($2::uuid = id OR ($2 IS NULL AND replace(phone, '+', '') = replace($3, '+', '')))
             FOR NO KEY UPDATE`, [business.id, existingDriverId, phone],
          );
          if (!driver?.active) throw new StaffAccessConflict("Ese domiciliario está pausado o dejó de estar disponible.");
          const member = await client.query("SELECT 1 FROM restaurant_staff WHERE driver_id = $1", [driver.id]);
          if (member.rowCount) throw new StaffAccessConflict("Ese domiciliario ya tiene un acceso vinculado.");
          assignedDriver = driver.id;
        }
      }
      const { rows: [user] } = await client.query<{ id: string }>(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, 'staff')
         ON CONFLICT (email) DO NOTHING RETURNING id`, [name, email, hash],
      );
      if (!user) throw new StaffAccessConflict("Ese correo ya tiene una cuenta. Usa el correo de otra persona del equipo.");
      await client.query("INSERT INTO restaurant_staff (user_id, business_id, module, driver_id) VALUES ($1, $2, $3, $4)",
        [user.id, business.id, selectedModule, assignedDriver]);
      return { id: user.id, name, email, module: selectedModule, active: true };
    });
    return NextResponse.json({ staff }, { status: 201, ...privateResponse });
  } catch (error) {
    if (!(error instanceof StaffAccessConflict)) throw error;
    return NextResponse.json({ error: error.message }, { status: 409, ...privateResponse });
  }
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
