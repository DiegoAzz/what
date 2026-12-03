import { query } from "@/lib/db";
import { readOrderReceipt, receiptIdPattern } from "@/lib/order-receipt";
import { renderOrderReceiptPdf } from "@/lib/order-receipt-pdf";
import { receiptPdfResponse } from "@/lib/share-order-receipt";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const businessId = new URL(request.url).searchParams.get("businessId");
  if (!receiptIdPattern.test(id) || !businessId || !receiptIdPattern.test(businessId)) {
    return new Response(null, { status: 404 });
  }
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) return new Response(null, { status: 404 });
  const receipt = await readOrderReceipt(id, businessId);
  if (!receipt?.paidAt) return new Response(null, { status: 404 });
  const { rows: [stored] } = await query<{ pdf: Buffer }>("SELECT pdf FROM order_receipt_pdfs WHERE order_id = $1", [id]);
  const pdf = stored?.pdf ?? await renderOrderReceiptPdf(receipt);
  return receiptPdfResponse(id, pdf, pdf.length, true);
}
