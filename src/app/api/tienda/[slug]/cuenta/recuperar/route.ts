import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { storefrontEmail, validStorefrontPassword } from "@/lib/storefront-credentials";
import { storefrontBusiness } from "@/lib/storefront-server";

type Context = { params: Promise<{ slug: string }> };
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };
const readToken = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value)
  ? createHash("sha256").update(value).digest("hex")
  : null;
const expiredLink = () => NextResponse.json({ error: "El enlace venció o ya fue usado. Solicita uno nuevo desde la tienda." }, { status: 400 });

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business || business.demo_profile) return NextResponse.json({ error: "No hay cuentas disponibles en esta tienda." }, { status: 404 });
  if (!request.headers.get("content-type")?.startsWith("application/json") || Number(request.headers.get("content-length")) > 4096) {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const body = await request.json().catch(() => null);

  if (body?.action === "request") {
    const email = storefrontEmail(body.email);
    if (!email) return NextResponse.json({ error: "Escribe un correo válido." }, { status: 400 });
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const sender = process.env.STOREFRONT_EMAIL_FROM?.trim();
    if (!apiKey || !sender) {
      return NextResponse.json({ error: "La recuperación por correo todavía no está disponible. Contacta a la tienda." }, { status: 503 });
    }
    after(async () => {
      const token = randomBytes(32).toString("base64url");
      const hash = readToken(token)!;
      try {
        const inserted = await query(
          `INSERT INTO storefront_password_resets (account_id, token_hash, expires_at)
           SELECT id, $3, NOW() + INTERVAL '30 minutes' FROM storefront_accounts
           WHERE business_id = $1 AND email = $2
           ON CONFLICT (account_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at, requested_at = NOW()
           WHERE storefront_password_resets.requested_at <= NOW() - INTERVAL '5 minutes'`,
          [business.id, email, hash],
        );
        if (!inserted.rowCount) return;
        const link = new URL(`/tienda/${encodeURIComponent(business.slug)}/recuperar`, process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online");
        link.hash = new URLSearchParams({ token }).toString();
        const sent = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: sender, to: [email], subject: "Recupera el acceso a tu cuenta",
            text: `Solicitaste cambiar la contraseña de tu cuenta en ${business.name}.\n\nAbre este enlace en los próximos 30 minutos para elegir una nueva contraseña:\n${link.href}\n\nSi no pediste el cambio, puedes ignorar este correo.`,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!sent.ok) throw new Error("El proveedor rechazó el envío");
      } catch {
        console.error("[Recuperación de tienda] No se pudo enviar el enlace");
        await query("DELETE FROM storefront_password_resets WHERE token_hash = $1", [hash]).catch(() => undefined);
      }
    });
    return NextResponse.json({ ok: true }, privateResponse);
  }

  if (body?.action !== "reset") return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  const hash = readToken(body.token);
  if (!hash) return expiredLink();
  if (!validStorefrontPassword(body.password)) {
    return NextResponse.json({ error: "Usa una contraseña de al menos 8 caracteres (hasta 72 bytes)." }, { status: 400 });
  }
  const { rows: [account] } = await query<{ id: string }>(
    `SELECT a.id FROM storefront_password_resets r JOIN storefront_accounts a ON a.id = r.account_id
     WHERE a.business_id = $1 AND r.token_hash = $2 AND r.expires_at > NOW()`, [business.id, hash],
  );
  if (!account) return expiredLink();
  const passwordHash = await bcrypt.hash(body.password, 12);
  const changed = await withTransaction(async (client) => {
    await client.query("SELECT id FROM storefront_accounts WHERE id = $1 FOR UPDATE", [account.id]);
    const consumed = await client.query(
      "DELETE FROM storefront_password_resets WHERE account_id = $1 AND token_hash = $2 AND expires_at > NOW()",
      [account.id, hash],
    );
    if (!consumed.rowCount) return false;
    await client.query(
      "UPDATE storefront_accounts SET password_hash = $2, failed_attempts = 0, locked_until = NULL WHERE id = $1",
      [account.id, passwordHash],
    );
    await client.query("DELETE FROM storefront_account_sessions WHERE account_id = $1", [account.id]);
    return true;
  });
  return changed ? NextResponse.json({ ok: true }, privateResponse) : expiredLink();
}
