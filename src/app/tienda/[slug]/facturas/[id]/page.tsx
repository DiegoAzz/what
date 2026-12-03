import { notFound } from "next/navigation";
import PrintOrderReceipt from "@/components/PrintOrderReceipt";
import OrderReceiptTicket from "@/components/OrderReceiptTicket";
import { readOrderReceipt, receiptIdPattern } from "@/lib/order-receipt";
import { storefrontBusiness, storefrontIdentity } from "@/lib/storefront-server";

export default async function StorefrontReceipt({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  if (!receiptIdPattern.test(id)) notFound();
  const business = await storefrontBusiness(slug);
  if (!business) notFound();
  const identity = await storefrontIdentity(business.id);
  if (!identity) notFound();
  const receipt = await readOrderReceipt(id, business.id, identity.phone);
  if (!receipt?.paidAt) notFound();

  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-3 text-slate-900 sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <PrintOrderReceipt downloadHref={`/api/tienda/${encodeURIComponent(slug)}/facturas/${id}`}>
        <OrderReceiptTicket receipt={receipt} />
      </PrintOrderReceipt>
    </main>
  );
}
