import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { query } from "@/lib/db";
import { isValidCurrency } from "@/lib/currency";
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
            u.email AS owner_email,
            u.name AS owner_name,
            (SELECT COUNT(*)::int FROM products p WHERE p.business_id = b.id) AS products_count,
            (SELECT COUNT(*)::int FROM orders o WHERE o.business_id = b.id) AS orders_count,
            (SELECT COUNT(*)::int FROM messages m WHERE m.business_id = b.id AND m.direction = 'outbound') AS outbound_messages_count
     FROM businesses b
     JOIN users u ON u.id = b.owner_id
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
    const expiresDays = Number(body.expiresDays || 30);
    const currency = isValidCurrency(String(body.currency || "")) ? String(body.currency) : "COP";
    const defaultShipping = currency === "COP" ? 5000 : 4;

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

    const bizRes = await query<{ id: string }>(
      `INSERT INTO businesses (
        owner_id, name, slug, phone_number_id, waba_id, access_token,
        plan_name, subscription_status, expires_at, welcome_message, currency, shipping_cost
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING id`,
      [
        ownerId,
        businessName,
        slug,
        phoneNumberId,
        wabaId,
        accessToken,
        planName,
        subscriptionStatus,
        expiresAt,
        `¡Hola! 👋 Bienvenido a *${businessName}*. Elige qué tipo de producto te interesa:`,
        currency,
        defaultShipping,
      ]
    );
    const businessId = bizRes.rows[0].id;

    // Productos de ejemplo iniciales para que pueda probar su embudo enseguida
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    const digitalPrice = currency === "COP" ? 25000 : 10;
    const physicalPrice = currency === "COP" ? 45000 : 25;
    await query(
      `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, image_url, delivery_url)
       VALUES
         ($1, 'Guía Digital de Bienvenida', 'digital', $5, 999, 'Entrega inmediata en PDF al confirmar pago', 'Producto digital de prueba listo para tu embudo automático.', $2, $3),
         ($1, 'Producto Físico Demo', 'fisico', $6, 10, 'Envío a domicilio en tu ciudad', 'Producto físico de ejemplo con control de stock y datos de envío.', $4, NULL)`,
      [
        businessId,
        `${baseUrl}/demo/guia-digital.jpg`,
        `${baseUrl}/demo/guia-demo.pdf`,
        `${baseUrl}/demo/combo-perro.jpg`,
        digitalPrice,
        physicalPrice,
      ]
    );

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

    await query(
      `UPDATE businesses
       SET subscription_status = COALESCE($2, subscription_status),
           plan_name = COALESCE($3, plan_name),
           phone_number_id = COALESCE($4, phone_number_id),
           waba_id = COALESCE($5, waba_id),
           access_token = COALESCE($6, access_token),
           expires_at = COALESCE($7, expires_at)
       WHERE id = $1`,
      [
        id,
        body.subscriptionStatus ?? null,
        body.planName ?? null,
        body.phoneNumberId !== undefined ? (body.phoneNumberId || null) : null,
        body.wabaId !== undefined ? (body.wabaId || null) : null,
        body.accessToken !== undefined ? (body.accessToken || null) : null,
        body.expiresAt ?? null,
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
