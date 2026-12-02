import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { query, withTransaction } from "./db";
import type { BusinessRow } from "./funnel";

const visitorCookie = "what_storefront";
const sessionAge = 30 * 24 * 60 * 60;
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

export async function storefrontIdentity(businessId: string, create = false): Promise<StorefrontIdentity | null> {
  const jar = await cookies();
  const accountToken = jar.get(accountCookie(businessId))?.value;
  if (accountToken && tokenPattern.test(accountToken)) {
    const { rows: [account] } = await query<StorefrontAccount>(
      `SELECT a.id, a.phone, a.name, a.email
       FROM storefront_account_sessions s JOIN storefront_accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1 AND a.business_id = $2 AND s.expires_at > NOW()`,
      [tokenHash(accountToken), businessId]
    );
    if (account) return { phone: account.phone, account };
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

export async function openStorefrontAccountSession(businessId: string, accountId: string) {
  const jar = await cookies();
  const key = accountCookie(businessId);
  const previous = jar.get(key)?.value;
  const token = randomBytes(32).toString("base64url");
  await withTransaction(async (client) => {
    await client.query(
      `DELETE FROM storefront_account_sessions
       WHERE account_id = $1 AND (expires_at <= NOW() OR token_hash = $2)`,
      [accountId, previous && tokenPattern.test(previous) ? tokenHash(previous) : null]
    );
    await client.query(
      "INSERT INTO storefront_account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, NOW() + $3 * INTERVAL '1 second')",
      [tokenHash(token), accountId, sessionAge]
    );
  });
  jar.set(key, token, { ...cookieOptions, maxAge: sessionAge });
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
