import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { storefrontEmail, validStorefrontPassword } from "@/lib/storefront-credentials";
import { readBirthDate } from "@/lib/customer-birthday";
import {
  closeStorefrontAccountSession, newStorefrontPhone, openStorefrontAccountSession,
  storefrontBusiness, storefrontIdentity,
} from "@/lib/storefront-server";

type Context = { params: Promise<{ slug: string }> };
const credentialsError = "El correo o la contraseña son incorrectos.";

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) return NextResponse.json({ error: "Tienda no disponible." }, { status: 404 });
  if (business.demo_profile) return NextResponse.json({ error: "Puedes probar la demo como visitante." }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Formato de solicitud inválido." }, { status: 415 });
  }

  const body = await request.json().catch(() => null);
  const email = storefrontEmail(body?.email);
  const password: unknown = body?.password;

  if (body?.mode === "register") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const birthDate = readBirthDate(body.birth_date);
    if (birthDate === undefined) return NextResponse.json({ error: "Revisa la fecha de cumpleaños." }, { status: 400 });
    const contact = typeof body.phone === "string" ? body.phone.trim() : "";
    const phoneDigits = contact.replace(/\D/g, "");
    if (contact && (!/^[+\d\s().-]+$/.test(contact) || !/^[1-9]\d{6,14}$/.test(phoneDigits))) {
      return NextResponse.json({ error: "Revisa el número de celular." }, { status: 400 });
    }
    if (!name || name.length > 120 || !email || !validStorefrontPassword(password)) {
      return NextResponse.json({ error: "Ingresa tu nombre, un correo válido y una contraseña de al menos 8 caracteres (hasta 72 bytes)." }, { status: 400 });
    }
    if (storefrontEmail(body.emailConfirmation) !== email) {
      return NextResponse.json({ error: "El correo y su confirmación deben coincidir." }, { status: 400 });
    }
    const identity = await storefrontIdentity(business.id);
    if (identity?.account) return NextResponse.json({ error: "Ya tienes una sesión abierta en esta tienda." }, { status: 409 });
    const phone = identity?.phone ?? newStorefrontPhone();
    const passwordHash = await bcrypt.hash(password, 12);
    const account = await withTransaction(async (client) => {
      const { rows: [created] } = await client.query<{ id: string }>(
        `INSERT INTO storefront_accounts (business_id, phone, name, email, password_hash)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`,
        [business.id, phone, name, email, passwordHash]
      );
      if (!created) return null;
      await client.query(
        `INSERT INTO customers (business_id, phone, nombre, correo, birth_date, contact_phone) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (business_id, phone) DO UPDATE SET nombre = EXCLUDED.nombre, correo = EXCLUDED.correo,
           birth_date = COALESCE(EXCLUDED.birth_date, customers.birth_date),
           contact_phone = COALESCE(EXCLUDED.contact_phone, customers.contact_phone), updated_at = NOW()`,
        [business.id, phone, name, email, birthDate, phoneDigits || null]
      );
      await client.query("UPDATE sessions SET contact_name = $3 WHERE business_id = $1 AND phone = $2", [business.id, phone, name]);
      return created;
    });
    if (!account) return NextResponse.json({ error: "Ya existe una cuenta para este correo o conversación. Inicia sesión." }, { status: 409 });
    const session = await openStorefrontAccountSession(business.id, account.id, passwordHash);
    if (!session) return NextResponse.json({ error: "La cuenta fue creada. Inicia sesión para continuar." }, { status: 409 });
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (body?.mode !== "login" || !email || !validStorefrontPassword(password)) {
    return NextResponse.json({ error: credentialsError }, { status: 401 });
  }
  const { rows: [account] } = await query<{ id: string; password_hash: string; locked: boolean }>(
    `SELECT id, password_hash, COALESCE(locked_until > NOW(), FALSE) AS locked
     FROM storefront_accounts WHERE business_id = $1 AND email = $2`,
    [business.id, email]
  );
  if (account?.locked) return NextResponse.json({ error: "Demasiados intentos. Vuelve a intentarlo en unos minutos." }, { status: 429 });
  if (!account || !(await bcrypt.compare(password, account.password_hash))) {
    if (account) {
      await query(
        `UPDATE storefront_accounts
         SET failed_attempts = CASE WHEN locked_until <= NOW() THEN 1 ELSE failed_attempts + 1 END,
             locked_until = CASE WHEN locked_until IS NULL AND failed_attempts >= 6 THEN NOW() + INTERVAL '15 minutes' END
         WHERE id = $1 AND password_hash = $2 AND (locked_until IS NULL OR locked_until <= NOW())`,
        [account.id, account.password_hash]
      );
    }
    return NextResponse.json({ error: credentialsError }, { status: 401 });
  }
  const guest = await storefrontIdentity(business.id);
  const session = await openStorefrontAccountSession(business.id, account.id, account.password_hash, {
    guestPhone: guest && !guest.account ? guest.phone : undefined,
    continueCheckout: body.continueCheckout === true,
  });
  if (!session) return NextResponse.json({ error: credentialsError }, { status: 401 });
  return NextResponse.json({ ok: true, resumeAction: session.resumeAction });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) return NextResponse.json({ error: "Tienda no disponible." }, { status: 404 });
  await closeStorefrontAccountSession(business.id);
  return NextResponse.json({ ok: true });
}
