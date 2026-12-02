import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";
import { storefrontBusiness, storefrontIdentity } from "@/lib/storefront-server";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const notFound = () => new Response(null, { status: 404 });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return notFound();

  const business = await storefrontBusiness(slug);
  if (!business) return notFound();
  const operator = await requireClientBusiness(business.id);
  const identity = await storefrontIdentity(business.id);
  const { rows: [receipt] } = await query<{ bytes: Buffer; media_type: string }>(
    `SELECT r.bytes, r.media_type FROM storefront_receipts r JOIN sessions s ON s.id = r.session_id
     WHERE r.id = $1 AND s.business_id = $2 AND ($3 OR s.phone = $4)
       AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = s.id AND m.ui_payload->>'receiptId' = $1::text)`,
    [id, business.id, operator?.business.id === business.id, identity?.phone ?? null]
  );
  if (!receipt) return notFound();

  return new Response(new Uint8Array(receipt.bytes), {
    headers: {
      "Content-Type": receipt.media_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
