import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { query } from "./db";
import type { BusinessRow } from "./funnel";

const visitorCookie = "what_storefront";

export async function storefrontBusiness(slug: string) {
  const { rows: [business] } = await query<BusinessRow & { slug: string }>(
    `SELECT * FROM businesses WHERE slug = $1 AND subscription_status IN ('active', 'trial')
       AND (expires_at IS NULL OR expires_at > NOW())`,
    [slug]
  );
  return business;
}

export async function storefrontPhone(create = false): Promise<string | null> {
  const jar = await cookies();
  let token = jar.get(visitorCookie)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    if (!create) return null;
    token = randomBytes(32).toString("base64url");
    jar.set(visitorCookie, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return `web:${createHash("sha256").update(token).digest("hex")}`;
}
