import { createHash, randomBytes } from "node:crypto";
import { query } from "./db";
import { readOrderReceipt, receiptFilename } from "./order-receipt";
import { renderOrderReceiptPdf } from "./order-receipt-pdf";

export function receiptTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function publishOrderReceipt(orderId: string, businessId: string) {
  const receipt = await readOrderReceipt(orderId, businessId);
  if (!receipt?.paidAt) throw new Error("El pedido no tiene un pago registrado.");
  const pdf = await renderOrderReceiptPdf(receipt);
  const token = randomBytes(32).toString("base64url");
  await query(
    `INSERT INTO order_receipt_pdfs (order_id, token_hash, pdf, expires_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '30 days')
     ON CONFLICT (order_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, pdf = EXCLUDED.pdf, expires_at = EXCLUDED.expires_at`,
    [orderId, receiptTokenHash(token), pdf],
  );
  const base = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
  return { documentUrl: `${base}/api/public/comprobantes/${token}`, documentFilename: receiptFilename(orderId) };
}

export async function readOrderReceiptPdf(orderId: string, businessId: string, { customerPhone, allowPending }: {
  customerPhone?: string;
  allowPending?: boolean;
} = {}) {
  const receipt = await readOrderReceipt(orderId, businessId, customerPhone);
  if (!receipt) return null;
  if (!receipt.paidAt) return allowPending ? renderOrderReceiptPdf(receipt) : null;
  const { rows: [stored] } = await query<{ pdf: Buffer }>("SELECT pdf FROM order_receipt_pdfs WHERE order_id = $1", [receipt.id]);
  return stored?.pdf ?? await renderOrderReceiptPdf(receipt);
}

export function receiptPdfResponse(orderId: string, bytes: Buffer | null, length: number, download = false) {
  return new Response(bytes && new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${receiptFilename(orderId)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
