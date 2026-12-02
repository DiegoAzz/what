import crypto from "crypto";

export interface WompiCheckoutParams {
  publicKey: string;
  integritySecret: string;
  reference: string;
  amountInCents: number;
  currency: string;
  redirectUrl?: string;
}

export function buildWompiCheckoutUrl(params: WompiCheckoutParams): string {
  const currency = (params.currency || "COP").toUpperCase();
  const amountInCents = Math.max(100, Math.round(params.amountInCents));
  const raw = `${params.reference}${amountInCents}${currency}${params.integritySecret}`;
  const signature = crypto.createHash("sha256").update(raw, "utf8").digest("hex");

  const qs = new URLSearchParams({
    "public-key": params.publicKey,
    currency,
    "amount-in-cents": String(amountInCents),
    reference: params.reference,
    "signature:integrity": signature,
  });
  if (params.redirectUrl) {
    qs.set("redirect-url", params.redirectUrl);
  }
  return `https://checkout.wompi.co/p/?${qs.toString()}`;
}

export function orderWompiCheckoutUrl(config: {
  currency?: string;
  wompi_enabled?: boolean;
  wompi_public_key?: string | null;
  wompi_integrity_secret?: string | null;
  wompi_events_secret?: string | null;
}, orderId: string, total: number): string | null {
  const currency = config.currency || "COP";
  if (
    currency !== "COP" || total < 1 || !config.wompi_enabled ||
    !config.wompi_public_key?.trim() || !config.wompi_integrity_secret?.trim() || !config.wompi_events_secret?.trim()
  ) return null;

  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
  return buildWompiCheckoutUrl({
    publicKey: config.wompi_public_key.trim(),
    integritySecret: config.wompi_integrity_secret.trim(),
    reference: `ORD_${orderId}`,
    amountInCents: Math.round(total * 100),
    currency,
    redirectUrl: `${appBase}/pedido/${orderId}`,
  });
}

function getNestedValue(obj: unknown, path: string): unknown {
  const keys = path.split(".");
  let current: unknown = obj;
  for (const key of keys) {
    if (current && typeof current === "object" && key in current) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return "";
    }
  }
  return current ?? "";
}

export function verifyWompiWebhookSignature(
  body: {
    data?: unknown;
    signature?: { properties?: string[]; checksum?: string };
    timestamp?: number;
  },
  headerChecksum: string | null,
  eventsSecret: string
): boolean {
  const checksum = (headerChecksum || body.signature?.checksum || "").trim().toLowerCase();
  const properties = body.signature?.properties;
  const timestamp = body.timestamp ?? (body.signature as { timestamp?: number } | undefined)?.timestamp;

  if (!checksum || !Array.isArray(properties) || timestamp === undefined) {
    return false;
  }

  let concatenated = "";
  for (const prop of properties) {
    concatenated += String(getNestedValue(body.data, prop));
  }
  concatenated += `${timestamp}${eventsSecret}`;

  const expected = crypto.createHash("sha256").update(concatenated, "utf8").digest("hex");
  if (expected.length !== checksum.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(checksum));
}
