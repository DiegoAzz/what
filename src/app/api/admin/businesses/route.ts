import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { isValidCurrency } from "@/lib/currency";
import { buildModuleDefaults } from "@/lib/templates";
import { requireSuperAdmin } from "@/lib/tenant";

function toSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `${base || "negocio"}-${Math.floor(100 + Math.random() * 900)}`;
}

export async function GET() {
  const admin = await requireSuperAdmin();
  if (!admin) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const businesses = await query(
    `SELECT b.*,
            (b.expires_at IS NOT NULL AND b.expires_at <= NOW()) AS expired,
            u.email AS owner_email,
            u.name AS owner_name,
            (SELECT COUNT(*)::int FROM products p WHERE p.business_id = b.id AND ((b.enable_digital AND p.type = 'digital') OR (b.enable_physical AND p.type = 'fisico'))) AS products_count,
            (SELECT COUNT(*)::int FROM orders o WHERE o.business_id = b.id) AS orders_count,
            (SELECT COUNT(*)::int FROM services s WHERE s.business_id = b.id) AS services_count,
            (SELECT COUNT(*)::int FROM appointments a WHERE a.business_id = b.id) AS appointments_count,
            (SELECT COUNT(*)::int FROM messages m WHERE m.business_id = b.id AND m.direction = 'outbound') AS outbound_messages_count
     FROM businesses b
     JOIN users u ON u.id = b.owner_id
     WHERE b.demo_profile IS NULL
     ORDER BY b.created_at DESC`
  );

  return NextResponse.json({ businesses: businesses.rows });
}

export async function POST(request: Request) {
  const admin = await requireSuperAdmin();
  if (!admin) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  try {
    const body = await request.json();
    const businessName = String(body.businessName || "").trim();
    const ownerName = String(body.ownerName || businessName).trim();
    const email = String(body.email || "").toLowerCase().trim();
    const password = String(body.password || "");
    const planName = String(body.planName || "Emprendedor").trim();
    const subscriptionStatus = ["active", "trial", "suspended"].includes(body.subscriptionStatus)
      ? body.subscriptionStatus
      : "active";
    const phoneNumberId = body.phoneNumberId ? String(body.phoneNumberId).trim() : null;
    const wabaId = body.wabaId ? String(body.wabaId).trim() : null;
    const accessToken = body.accessToken ? String(body.accessToken).trim() : null;
    const messagingProvider = body.messagingProvider === "twilio" ? "twilio" : "meta";
    const twilioAccountSid = body.twilioAccountSid ? String(body.twilioAccountSid).trim() : null;
    const twilioAuthToken = body.twilioAuthToken ? String(body.twilioAuthToken).trim() : null;
    const twilioWhatsappFrom = body.twilioWhatsappFrom
      ? String(body.twilioWhatsappFrom).trim()
      : null;
    const expiresDays = Number(body.expiresDays || 30);
    const currency = isValidCurrency(String(body.currency || "")) ? String(body.currency) : "COP";
    const defaultShipping = currency === "COP" ? 5000 : 4;
    const enableDigital = body.enableDigital !== undefined ? Boolean(body.enableDigital) : true;
    const enablePhysical = body.enablePhysical !== undefined ? Boolean(body.enablePhysical) : true;
    const enableAppointments =
      body.enableAppointments !== undefined ? Boolean(body.enableAppointments) : false;

    if (!enableDigital && !enablePhysical && !enableAppointments) {
      return NextResponse.json(
        { error: "Activa al menos un módulo (Digital, Físico o Turnos)." },
        { status: 400 }
      );
    }

    if (!businessName || !email || password.length < 6) {
      return NextResponse.json(
        { error: "Nombre de negocio, correo y contraseña (mín. 6 caracteres) son obligatorios." },
        { status: 400 }
      );
    }

    const existingUser = await query("SELECT id FROM users WHERE email = $1", [email]);
    if ((existingUser.rowCount || 0) > 0) {
      return NextResponse.json({ error: "Ya existe un usuario con ese correo." }, { status: 409 });
    }

    const hash = await bcrypt.hash(password, 10);
    const userRes = await query<{ id: string }>(
      "INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, $3, 'client') RETURNING id",
      [email, hash, ownerName]
    );
    const ownerId = userRes.rows[0].id;
    const slug = toSlug(businessName);
    const expiresAt = new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toISOString();
    const defaults = buildModuleDefaults(businessName, {
      enablePhysical,
      enableDigital,
      enableAppointments,
    });

    const bizRes = await query<{ id: string }>(
      `INSERT INTO businesses (
        owner_id, name, slug, phone_number_id, waba_id, access_token,
        messaging_provider, twilio_account_sid, twilio_auth_token, twilio_whatsapp_from,
        plan_name, subscription_status, expires_at, welcome_message, faq_text, currency, shipping_cost,
        enable_digital, enable_physical, enable_appointments
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
      RETURNING id`,
      [
        ownerId,
        businessName,
        slug,
        phoneNumberId,
        wabaId,
        accessToken,
        messagingProvider,
        twilioAccountSid,
        twilioAuthToken,
        twilioWhatsappFrom,
        planName,
        subscriptionStatus,
        expiresAt,
        defaults.welcomeMessage,
        defaults.faqText,
        currency,
        defaultShipping,
        enableDigital,
        enablePhysical,
        enableAppointments,
      ]
    );
    const businessId = bizRes.rows[0].id;

    // Datos demo iniciales según los módulos contratados
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    const digitalPrice = currency === "COP" ? 25000 : 10;
    const physicalPrice = currency === "COP" ? 45000 : 25;
    if (enableDigital) {
      await query(
        `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
         VALUES ($1, 'Guía Digital de Bienvenida', 'digital', $4, 999, 'Entrega inmediata en PDF al confirmar pago', 'Producto digital de prueba listo para tu embudo automático.', $2, $3)`,
        [businessId, `${baseUrl}/demo/guia-digital.jpg`, `${baseUrl}/demo/guia-demo.pdf`, digitalPrice]
      );
    }
    if (enablePhysical) {
      await query(
        `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
         VALUES ($1, 'Producto Físico Demo', 'fisico', $3, 10, 'Envío a domicilio en tu ciudad', 'Producto físico de ejemplo con control de stock y datos de envío.', $2, NULL)`,
        [businessId, `${baseUrl}/demo/combo-perro.jpg`, physicalPrice]
      );
    }
    if (enableAppointments) {
      const srvPrice = currency === "COP" ? 20000 : 15;
      await query(
        `INSERT INTO services (business_id, name, price, duration_minutes, short_desc, long_desc, image_url)
         VALUES ($1, 'Cita / Servicio Demo', $2, 30, 'Reserva tu turno al instante por WhatsApp', 'Servicio de ejemplo listo para agendar fecha y hora disponible.', $3)`,
        [businessId, srvPrice, `${baseUrl}/demo/servicio-turno.jpg`]
      );
    }

    return NextResponse.json({ ok: true, businessId }, { status: 201 });
  } catch (err) {
    console.error("[Admin Create Business Error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando negocio" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const admin = await requireSuperAdmin();
  if (!admin) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  try {
    const body = await request.json();
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: "Falta id" }, { status: 400 });

    if (body.expiresOn !== undefined) {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
        return NextResponse.json({ error: "Negocio inválido." }, { status: 400 });
      }
      const day = body.expiresOn;
      if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < "0001-01-01") {
        return NextResponse.json({ error: "Elige una fecha de vencimiento válida." }, { status: 400 });
      }
      const date = new Date(`${day}T00:00:00Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
        return NextResponse.json({ error: "Elige una fecha de vencimiento válida." }, { status: 400 });
      }
      const { rows: [business] } = await query<{ expires_at: Date; expired: boolean }>(
        `UPDATE businesses
         SET expires_at = ((($2::date + 1)::timestamp AT TIME ZONE 'America/Bogota') - INTERVAL '1 millisecond')
         WHERE id = $1 AND demo_profile IS NULL
         RETURNING expires_at, (expires_at <= NOW()) AS expired`,
        [id, day],
      );
      if (!business) return NextResponse.json({ error: "Negocio no encontrado." }, { status: 404 });
      return NextResponse.json(business);
    }

    if (body.extendDays) {
      const days = Math.max(1, Number(body.extendDays));
      await query(
        `UPDATE businesses
         SET subscription_status = 'active',
             expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW()) + ($2 || ' days')::interval
         WHERE id = $1`,
        [id, String(days)]
      );
      return NextResponse.json({ ok: true });
    }

    const nextProvider =
      body.messagingProvider === "twilio" || body.messagingProvider === "meta"
        ? body.messagingProvider
        : null;

    const prevRes = await query<{
      name: string;
      enable_digital: boolean;
      enable_physical: boolean;
      enable_appointments: boolean;
    }>(
      "SELECT name, enable_digital, enable_physical, enable_appointments FROM businesses WHERE id = $1",
      [id]
    );
    const prev = prevRes.rows[0];
    const nextDigital =
      body.enableDigital !== undefined ? Boolean(body.enableDigital) : prev?.enable_digital;
    const nextPhysical =
      body.enablePhysical !== undefined ? Boolean(body.enablePhysical) : prev?.enable_physical;
    const nextAppointments =
      body.enableAppointments !== undefined
        ? Boolean(body.enableAppointments)
        : prev?.enable_appointments;
    const modulesChanged =
      prev &&
      (nextDigital !== prev.enable_digital ||
        nextPhysical !== prev.enable_physical ||
        nextAppointments !== prev.enable_appointments);
    const shouldUpdateTemplates = Boolean(modulesChanged && body.resetTemplates !== false);
    const nextDefaults =
      shouldUpdateTemplates && prev
        ? buildModuleDefaults(prev.name, {
            enablePhysical: nextPhysical,
            enableDigital: nextDigital,
            enableAppointments: nextAppointments,
          })
        : null;

    await query(
      `UPDATE businesses
       SET subscription_status = COALESCE($2, subscription_status),
           plan_name = COALESCE($3, plan_name),
           phone_number_id = COALESCE($4, phone_number_id),
           waba_id = COALESCE($5, waba_id),
           access_token = COALESCE($6, access_token),
           expires_at = COALESCE($7, expires_at),
           enable_digital = COALESCE($8, enable_digital),
           enable_physical = COALESCE($9, enable_physical),
           enable_appointments = COALESCE($10, enable_appointments),
           messaging_provider = COALESCE($11, messaging_provider),
           twilio_account_sid = COALESCE($12, twilio_account_sid),
           twilio_auth_token = COALESCE($13, twilio_auth_token),
           twilio_whatsapp_from = COALESCE($14, twilio_whatsapp_from),
           welcome_message = COALESCE($15, welcome_message),
           faq_text = COALESCE($16, faq_text)
       WHERE id = $1`,
      [
        id,
        body.subscriptionStatus ?? null,
        body.planName ?? null,
        body.phoneNumberId !== undefined ? (body.phoneNumberId || null) : null,
        body.wabaId !== undefined ? (body.wabaId || null) : null,
        body.accessToken !== undefined ? (body.accessToken || null) : null,
        body.expiresAt ?? null,
        body.enableDigital !== undefined ? Boolean(body.enableDigital) : null,
        body.enablePhysical !== undefined ? Boolean(body.enablePhysical) : null,
        body.enableAppointments !== undefined ? Boolean(body.enableAppointments) : null,
        nextProvider,
        body.twilioAccountSid !== undefined ? (String(body.twilioAccountSid).trim() || null) : null,
        body.twilioAuthToken !== undefined ? (String(body.twilioAuthToken).trim() || null) : null,
        body.twilioWhatsappFrom !== undefined
          ? (String(body.twilioWhatsappFrom).trim() || null)
          : null,
        nextDefaults ? nextDefaults.welcomeMessage : null,
        nextDefaults ? nextDefaults.faqText : null,
      ]
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error actualizando negocio" },
      { status: 500 }
    );
  }
}
