import { query } from "@/lib/db";
import { receiptPdfResponse, receiptTokenHash } from "@/lib/share-order-receipt";

type Context = { params: Promise<{ token: string }> };

async function respond({ params }: Context, includePdf: boolean) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return new Response(null, { status: 404 });
  const { rows: [document] } = await query<{ order_id: string; pdf: Buffer | null; length: number }>(
    `SELECT order_id, CASE WHEN $2::boolean THEN pdf ELSE NULL END AS pdf, octet_length(pdf) AS length
     FROM order_receipt_pdfs WHERE token_hash = $1 AND expires_at > NOW()`,
    [receiptTokenHash(token), includePdf],
  );
  if (!document) return new Response(null, { status: 404 });
  return receiptPdfResponse(document.order_id, document.pdf, document.length);
}

export function GET(_request: Request, context: Context) {
  return respond(context, true);
}

export function HEAD(_request: Request, context: Context) {
  return respond(context, false);
}
