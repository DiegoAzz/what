import Image from "next/image";
import { notFound } from "next/navigation";
import PrintOrderReceipt from "@/components/PrintOrderReceipt";
import { readOrderReceipt, receiptIdPattern } from "@/lib/order-receipt";
import { requireClientBusiness } from "@/lib/tenant";

export default async function OrderReceipt({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ businessId?: string }>;
}) {
  const { id } = await params;
  const { businessId } = await searchParams;
  if (!receiptIdPattern.test(id) || !businessId || !receiptIdPattern.test(businessId)) notFound();
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) notFound();
  const receipt = await readOrderReceipt(id, businessId);
  if (!receipt) notFound();

  const logo = receipt.logo ? `data:image/png;base64,${receipt.logo.toString("base64")}` : null;
  const download = receipt.paidAt ? `/api/client/facturas/${id}?businessId=${businessId}` : undefined;
  const whatsapp = download && receipt.customerPhone
    ? `https://wa.me/${receipt.customerPhone}?text=${encodeURIComponent(`Hola, te comparto el ${receipt.title.toLowerCase()}.`)}`
    : undefined;

  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-4 text-slate-900 sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <PrintOrderReceipt backHref={`/dashboard?businessId=${businessId}&tab=orders`} downloadHref={download} whatsappHref={whatsapp}>
        <article className="space-y-1.5 px-1.5 py-2 text-[11px] leading-tight text-black [overflow-wrap:anywhere]">
          <header className="text-center print:break-inside-avoid">
            {logo && <Image src={logo} width={128} height={45} alt={`Logo de ${receipt.businessName}`} unoptimized loading="eager" className="mx-auto mb-1 h-[12mm] w-[34mm] max-w-full object-contain" />}
            <h1 className="text-sm leading-tight font-bold">{receipt.name}</h1>
            {receipt.businessLines.map((line, index) => <p key={index}>{line}</p>)}
            <p className="mt-1 font-semibold">{receipt.title}</p>
            <time className="block" dateTime={receipt.createdAt.toISOString()}>{receipt.orderDate}</time>
          </header>
          <div className="border-t border-dashed border-black pt-1 print:break-inside-avoid">
            <p className="font-semibold">{receipt.fulfillment}</p>
            {receipt.customerLines.map((line, index) => <p key={index}>{line}</p>)}
          </div>
          <section aria-labelledby="receipt-products">
            <h2 id="receipt-products" className="sr-only">Productos</h2>
            <ul className="space-y-1 border-t border-dashed border-black pt-1">
              {receipt.items.map((item) => (
                <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 print:break-inside-avoid">
                  <div>
                    <p>{item.label}</p>
                    {item.unit && <p className="text-[10px]">{item.unit}</p>}
                  </div>
                  <p className="text-right font-medium tabular-nums">{item.total}</p>
                </li>
              ))}
            </ul>
          </section>
          <footer className="border-t border-dashed border-black pt-1 print:break-inside-avoid">
            <dl>
              {receipt.shipping && (
                <>
                  <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd>{receipt.subtotal}</dd></div>
                  <div className="flex justify-between gap-2"><dt>Domicilio</dt><dd>{receipt.shipping}</dd></div>
                </>
              )}
              <div className="flex justify-between gap-2 text-xs font-bold"><dt>Total</dt><dd>{receipt.total}</dd></div>
            </dl>
            <p className="mt-0.5">{receipt.status}</p>
            {receipt.paidAt && <p>{receipt.paidAt}</p>}
          </footer>
        </article>
      </PrintOrderReceipt>
    </main>
  );
}
