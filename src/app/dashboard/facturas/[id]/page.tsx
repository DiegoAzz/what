import { notFound } from "next/navigation";
import PrintOrderReceipt from "@/components/PrintOrderReceipt";
import OrderReceiptTicket from "@/components/OrderReceiptTicket";
import { readOrderReceipt, receiptIdPattern } from "@/lib/order-receipt";
import { requireClientBusiness } from "@/lib/tenant";

export default async function OrderReceipt({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ businessId?: string; vista?: string }>;
}) {
  const { id } = await params;
  const { businessId, vista } = await searchParams;
  if (!receiptIdPattern.test(id) || !businessId || !receiptIdPattern.test(businessId)) notFound();
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) notFound();
  const receipt = await readOrderReceipt(id, businessId);
  if (!receipt) notFound();

  const download = `/api/client/facturas/${id}?businessId=${businessId}`;
  const whatsapp = receipt.paidAt && receipt.customerPhone
    ? `https://wa.me/${receipt.customerPhone}?text=${encodeURIComponent(`Hola, te comparto el ${receipt.title.toLowerCase()}.`)}`
    : undefined;

  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-4 text-slate-900 sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <PrintOrderReceipt backHref={vista === "modal" ? undefined : `/dashboard?businessId=${businessId}&tab=orders`} downloadHref={download} whatsappHref={whatsapp}>
        <OrderReceiptTicket receipt={receipt} />
      </PrintOrderReceipt>
    </main>
  );
}
