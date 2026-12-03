import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import type { BusinessRow } from "./funnel";
import { cartItemKey, type CartItem } from "./order-items";

const visitorCookie = "what_storefront";
const sessionAge = 90 * 24 * 60 * 60;
const renewalWindow = sessionAge - 7 * 24 * 60 * 60;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const accountCookie = (businessId: string) => `what_storefront_account_${businessId}`;
const guestCookie = (businessId: string) => `what_storefront_guest_${businessId}`;
const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

type StorefrontAccount = { id: string; name: string; email: string; phone: string };
export type StorefrontIdentity = { phone: string; account: StorefrontAccount | null };

export function newStorefrontPhone() {
  return `web:${randomBytes(32).toString("hex")}`;
}

export async function storefrontBusiness(slug: string) {
  const { rows: [business] } = await query<BusinessRow & { slug: string }>(
    `SELECT * FROM businesses WHERE slug = $1 AND subscription_status IN ('active', 'trial')
       AND (expires_at IS NULL OR expires_at > NOW())`,
    [slug]
  );
  return business;
}

export async function storefrontIdentity(businessId: string, { create, renew }: { create?: boolean; renew?: boolean } = {}): Promise<StorefrontIdentity | null> {
  const jar = await cookies();
  const accountToken = jar.get(accountCookie(businessId))?.value;
  if (accountToken && tokenPattern.test(accountToken)) {
    const hash = tokenHash(accountToken);
    const { rows: [account] } = await query<StorefrontAccount & { renewal_due: boolean }>(
      `SELECT a.id, a.phone, a.name, a.email, s.expires_at < NOW() + $3 * INTERVAL '1 second' AS renewal_due
       FROM storefront_account_sessions s JOIN storefront_accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1 AND a.business_id = $2 AND s.expires_at > NOW()`,
      [hash, businessId, renewalWindow]
    );
    if (account) {
      if (renew && account.renewal_due) {
        const renewed = await query(
          "UPDATE storefront_account_sessions SET expires_at = NOW() + $2 * INTERVAL '1 second' WHERE token_hash = $1 AND expires_at > NOW()",
          [hash, sessionAge],
        );
        if (renewed.rowCount) jar.set(accountCookie(businessId), accountToken, { ...cookieOptions, maxAge: sessionAge });
      }
      return { phone: account.phone, account };
    }
  }

  const visitorToken = jar.get(guestCookie(businessId))?.value ?? jar.get(visitorCookie)?.value;
  if (visitorToken && tokenPattern.test(visitorToken)) {
    const phone = `web:${tokenHash(visitorToken)}`;
    const claimed = await query("SELECT 1 FROM storefront_accounts WHERE business_id = $1 AND phone = $2", [businessId, phone]);
    if (!claimed.rowCount) return { phone, account: null };
  }
  if (!create) return null;
  const token = randomBytes(32).toString("base64url");
  jar.set(guestCookie(businessId), token, { ...cookieOptions, maxAge: 60 * 60 * 24 * 365 });
  return { phone: `web:${tokenHash(token)}`, account: null };
}

async function restoreGuestCheckout(
  client: PoolClient, businessId: string, account: Pick<StorefrontAccount, "phone" | "name">,
  guestPhone: string, continueCheckout: boolean,
) {
  if (guestPhone === account.phone) return null;
  const { rows: [guest] } = await client.query<{ id: string; cart_items: CartItem[]; digital_product_id: string | null }>(
    `SELECT s.id, s.cart_items, p.id AS digital_product_id FROM sessions s
     LEFT JOIN products p ON s.selected_product_id = p.id AND p.business_id = s.business_id AND p.type = 'digital' AND p.active
     WHERE s.business_id = $1 AND s.phone = $2
       AND NOT EXISTS (SELECT 1 FROM storefront_accounts a WHERE a.business_id = s.business_id AND a.phone = s.phone)
     FOR UPDATE OF s`, [businessId, guestPhone],
  );
  if (!guest || (!guest.cart_items.length && !(continueCheckout && guest.digital_product_id))) return null;

  await client.query(
    "INSERT INTO sessions (business_id, phone, contact_name) VALUES ($1, $2, $3) ON CONFLICT (business_id, phone) DO NOTHING",
    [businessId, account.phone, account.name],
  );
  const { rows: [current] } = await client.query<{ id: string; cart_items: CartItem[]; bot_paused: boolean; step: string }>(
    "SELECT id, cart_items, bot_paused, step FROM sessions WHERE business_id = $1 AND phone = $2 FOR UPDATE",
    [businessId, account.phone],
  );
  if (current.bot_paused || current.step === "ESPERANDO_COMPROBANTE") return null;
  const cart = [...new Map([...current.cart_items, ...guest.cart_items].map((item) => [cartItemKey(item), item])).values()];
  const digitalProduct = continueCheckout ? guest.digital_product_id : null;
  const action = digitalProduct ? "COMPRAR_AHORA" : continueCheckout ? "CARRITO_CONFIRMAR" : "CARRITO_VER";
  await client.query(
    `UPDATE sessions SET step = $2, selected_product_id = $3, cart_items = $4, captured_data = $5, last_interaction = NOW()
     WHERE id = $1`,
    [current.id, digitalProduct ? "DETALLE" : "CARRITO", digitalProduct, JSON.stringify(cart),
      JSON.stringify({ _options: [{ id: action, title: digitalProduct ? "Comprar ahora" : "Continuar con el carrito" }] })],
  );
  await client.query("UPDATE sessions SET cart_items = '[]'::jsonb WHERE id = $1", [guest.id]);
  return action;
}

export async function openStorefrontAccountSession(businessId: string, accountId: string, passwordHash: string, options?: {
  guestPhone?: string;
  continueCheckout?: boolean;
}) {
  const jar = await cookies();
  const key = accountCookie(businessId);
  const previous = jar.get(key)?.value;
  const token = randomBytes(32).toString("base64url");
  const result = await withTransaction(async (client) => {
    const { rows: [account] } = await client.query<Pick<StorefrontAccount, "phone" | "name">>(
      `SELECT phone, name FROM storefront_accounts
       WHERE id = $1 AND business_id = $2 AND password_hash = $3 FOR UPDATE`,
      [accountId, businessId, passwordHash],
    );
    if (!account) return null;
    await client.query("UPDATE storefront_accounts SET failed_attempts = 0, locked_until = NULL WHERE id = $1", [accountId]);
    await client.query(
      `DELETE FROM storefront_account_sessions
       WHERE account_id = $1 AND (expires_at <= NOW() OR token_hash = $2)`,
      [accountId, previous && tokenPattern.test(previous) ? tokenHash(previous) : null]
    );
    await client.query(
      "INSERT INTO storefront_account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, NOW() + $3 * INTERVAL '1 second')",
      [tokenHash(token), accountId, sessionAge]
    );
    const resumeAction = options?.guestPhone
      ? await restoreGuestCheckout(client, businessId, account, options.guestPhone, Boolean(options.continueCheckout))
      : null;
    return { resumeAction };
  });
  if (!result) return null;
  jar.set(key, token, { ...cookieOptions, maxAge: sessionAge });
  return result;
}

export async function closeStorefrontAccountSession(businessId: string) {
  const jar = await cookies();
  const key = accountCookie(businessId);
  const token = jar.get(key)?.value;
  if (token && tokenPattern.test(token)) {
    await query(
      `DELETE FROM storefront_account_sessions s USING storefront_accounts a
       WHERE s.account_id = a.id AND a.business_id = $1 AND s.token_hash = $2`,
      [businessId, tokenHash(token)]
    );
  }
  jar.set(key, "", { ...cookieOptions, maxAge: 0 });
}
