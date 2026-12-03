import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { fastFoodDemoItems } from "@/lib/fast-food-demo";
import { maxSalesDemoDays, salesDemoProfiles, type SalesDemo } from "@/lib/sales-demos";
import { buildModuleDefaults } from "@/lib/templates";
import { requireSuperAdmin } from "@/lib/tenant";
import { tableIdPattern } from "@/lib/restaurant-table";

const demoFields = `id, name, slug, demo_profile AS profile, expires_at AS "expiresAt",
  (subscription_status <> 'suspended' AND expires_at > NOW()) AS active,
  (subscription_status = 'suspended') AS suspended`;
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

function readDays(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxSalesDemoDays ? value : null;
}

export async function GET() {
  if (!await requireSuperAdmin()) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  const result = await query<SalesDemo>(
    `SELECT ${demoFields} FROM businesses WHERE demo_profile IS NOT NULL ORDER BY created_at DESC, id DESC`,
  );
  return NextResponse.json({ demos: result.rows }, privateResponse);
}

export async function POST(request: Request) {
  const admin = await requireSuperAdmin();
  if (!admin) return NextResponse.json({ error: "No autorizado." }, { status: 403 });

  const body = await request.json().catch(() => null);
  const profile = salesDemoProfiles.find(({ id }) => id === body?.profile);
  const days = readDays(body?.days);
  const title = typeof body?.name === "string" ? body.name.trim() : "";
  if (!profile || days === null || title.length > 80 || title.includes("\0")) {
    return NextResponse.json({ error: `Elige una plantilla y una duración de 1 a ${maxSalesDemoDays} días.` }, { status: 400 });
  }

  const name = title || `Demo · ${profile.label}`;
  const slug = `demo-${randomBytes(18).toString("hex")}`;
  const baseUrl = new URL(process.env.NEXT_PUBLIC_APP_URL || request.url).origin;
  const defaults = buildModuleDefaults(name, {
    enableDigital: profile.digital,
    enablePhysical: profile.physical,
    enableAppointments: profile.appointments,
  });
  try {
    const demo = await withTransaction(async (client) => {
      const { rows: [business] } = await client.query<SalesDemo>(
        `INSERT INTO businesses (owner_id, name, slug, plan_name, subscription_status, expires_at,
            demo_profile, enable_digital, enable_physical, enable_appointments, welcome_message, faq_text,
            work_start_hour, work_end_hour, work_days, shipping_mode, shipping_cost, demo_food_extras_added)
         VALUES ($1, $2, $3, 'Demostración', 'trial', NOW() + $4::int * INTERVAL '24 hours', $5,
           $6, $7, $8, $9, $10, 0, 24, '0,1,2,3,4,5,6', 'fixed', 5000, TRUE)
         RETURNING ${demoFields}`,
        [admin.userId, name, slug, days, profile.id, profile.digital, profile.physical, profile.appointments,
          defaults.welcomeMessage, defaults.faqText],
      );
      if (profile.physical) {
        await client.query(
          `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url)
           SELECT $1, p.name, 'fisico', p.price, p.stock, p.summary, p.description, p.image
           FROM jsonb_to_recordset($2::jsonb) AS p(name text, price numeric, stock int, summary text, description text, image text)`,
          [business.id, JSON.stringify(fastFoodDemoItems.map((item) => ({
            name: item.name, price: item.copPrice, stock: item.stock, summary: item.shortDescription,
            description: item.description, image: baseUrl + item.imagePath,
          })))],
        );
        await client.query("INSERT INTO restaurant_tables (business_id, name) VALUES ($1, 'Mesa de demostración')", [business.id]);
      }
      if (profile.digital) {
        await client.query(
          `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
           VALUES ($1, 'Guía digital de muestra', 'digital', 25000, 999,
             'PDF disponible al simular el pago', 'Guía descargable para probar el flujo de entrega digital.',
             $2, $3)`,
          [business.id, baseUrl + "/demo/guia-digital.jpg", baseUrl + "/demo/guia-demo.pdf"],
        );
      }
      if (profile.appointments) {
        await client.query(
          `INSERT INTO services (business_id, name, price, duration_minutes, short_desc, long_desc, image_url)
           VALUES ($1, 'Corte clásico', 25000, 30, 'Corte y peinado', 'Reserva un turno para corte y peinado.', $2),
                  ($1, 'Arreglo de barba', 15000, 20, 'Perfilado de barba', 'Reserva un turno para arreglo de barba.', $2),
                  ($1, 'Corte y barba', 35000, 45, 'Servicio combinado', 'Reserva un turno para corte y barba.', $2)`,
          [business.id, baseUrl + "/demo/servicio-turno.jpg"],
        );
      }
      return business;
    });
    return NextResponse.json({ demo }, { status: 201, ...privateResponse });
  } catch (error) {
    console.error("[Demo] Error al preparar la plantilla", error);
    return NextResponse.json({ error: "No se pudo preparar la demo. Inténtalo de nuevo." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!await requireSuperAdmin()) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const days = readDays(body?.days);
  const status = body?.action === "suspend" ? "suspended" : body?.action === "resume" ? "trial" : null;
  if (typeof body?.id !== "string" || !tableIdPattern.test(body.id) || (body.action === undefined ? days === null : !status || body.days !== undefined)) {
    return NextResponse.json({ error: "Revisa la demo y la duración solicitada." }, { status: 400 });
  }
  const { rows: [demo] } = await query<SalesDemo>(
    `UPDATE businesses
     SET expires_at = COALESCE(NOW() + $2::int * INTERVAL '24 hours', expires_at),
         subscription_status = COALESCE($3, subscription_status)
     WHERE id = $1 AND demo_profile IS NOT NULL RETURNING ${demoFields}`,
    [body.id, days, status],
  );
  return demo ? NextResponse.json({ demo }, privateResponse) : NextResponse.json({ error: "Demo no encontrada." }, { status: 404 });
}

export async function DELETE(request: Request) {
  if (!await requireSuperAdmin()) return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string" || !tableIdPattern.test(body.id)) {
    return NextResponse.json({ error: "Selecciona una demo válida." }, { status: 400 });
  }
  const { rowCount } = await query("DELETE FROM businesses WHERE id = $1 AND demo_profile IS NOT NULL", [body.id]);
  return rowCount ? NextResponse.json({ ok: true }, privateResponse) : NextResponse.json({ error: "Demo no encontrada." }, { status: 404 });
}
