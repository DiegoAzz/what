import { receiptIdPattern } from "@/lib/order-receipt";
import { readOrderReceiptPdf, receiptPdfResponse } from "@/lib/share-order-receipt";
import { storefrontBusiness, storefrontIdentity } from "@/lib/storefront-server";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  if (!receiptIdPattern.test(id)) return notFound();
  const business = await storefrontBusiness(slug);
  if (!business) return notFound();
  const identity = await storefrontIdentity(business.id);
  if (!identity) return notFound();
  const pdf = await readOrderReceiptPdf(id, business.id, { customerPhone: identity.phone });
  return pdf ? receiptPdfResponse(id, pdf, pdf.length) : notFound();
}
