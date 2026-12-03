import { receiptIdPattern } from "@/lib/order-receipt";
import { readOrderReceiptPdf, receiptPdfResponse } from "@/lib/share-order-receipt";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const businessId = new URL(request.url).searchParams.get("businessId");
  if (!receiptIdPattern.test(id) || !businessId || !receiptIdPattern.test(businessId)) {
    return new Response(null, { status: 404 });
  }
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) return new Response(null, { status: 404 });
  const pdf = await readOrderReceiptPdf(id, businessId, { allowPending: true });
  if (!pdf) return new Response(null, { status: 404 });
  return receiptPdfResponse(id, pdf, pdf.length, true);
}
