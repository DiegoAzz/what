import Image from "next/image";
import { notFound } from "next/navigation";
import PrintOrderReceipt from "@/components/PrintOrderReceipt";
import { formatMoney } from "@/lib/currency";
import { query } from "@/lib/db";
import { orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { itemSubtotal, type OrderItem } from "@/lib/order-items";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import { requireClientBusiness } from "@/lib/tenant";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Bogota",
});

export default async function OrderReceipt({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ businessId?: string }>;
}) {
  const { id } = await params;
  const { businessId } = await searchParams;
  if (!uuid.test(id) || !businessId || !uuid.test(businessId)) notFound();
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) notFound();

  const { rows: [order] } = await query<{
    id: string; created_at: Date; paid_at: Date | null; status: string; currency: string | null;
    product_id: string; product_name: string; type: "fisico" | "digital"; items: OrderItem[];
    subtotal: string; shipping: string; total: string; fulfillment_mode: OrderFulfillment | null;
    payment_method: PaymentMethod | null; transfer_provider: TransferProvider | null;
    customer_data: { nombre?: string; cedula?: string; direccion?: string; ciudad?: string }; table_name: string | null;
    invoice_logo: Buffer | null;
  }>(
    `SELECT o.*, p.name AS product_name, t.name AS table_name, logo.png AS invoice_logo
     FROM orders o JOIN products p ON p.id = o.product_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     LEFT JOIN business_invoice_logos logo ON logo.business_id = o.business_id
     WHERE o.id = $1 AND o.business_id = $2`,
    [id, businessId]
  );
  if (!order) notFound();

  const business = ctx.business;
  const fiscal = business.invoice_details;
  const legalName = fiscal?.legalName || business.name;
  const businessAddress = [fiscal?.address || business.store_address, fiscal?.city].filter(Boolean).join(", ");
  const currency = order.currency || business.currency || "COP";
  const mode = order.fulfillment_mode || "delivery";
  const fulfillment = order.type === "digital" ? "Entrega digital" : orderFulfillmentLabels[mode];
  const address = order.type === "fisico" && mode === "delivery"
    ? [order.customer_data?.direccion, order.customer_data?.ciudad].filter(Boolean).join(", ") : "";
  const items = order.items?.length ? order.items : [{
    productId: order.product_id, name: order.product_name, quantity: 1, unitPrice: Number(order.subtotal),
  }];
  const status: Record<string, string> = {
    pending: "Pendiente", paid: "Pagado", preparing: "En preparación", ready: orderReadyLabel(mode),
    on_the_way: "En camino", shipped: "Enviado", delivered: orderCompletedLabel(mode), cancelled: "Cancelado",
  };
  const payment = order.payment_method ? paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode) : "";
  const logo = order.invoice_logo ? `data:image/png;base64,${order.invoice_logo.toString("base64")}` : null;

  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-4 text-slate-900 sm:px-6 print:min-h-0 print:bg-white print:p-0">
      <PrintOrderReceipt backHref={`/dashboard?businessId=${businessId}&tab=orders`}>
        <article className="space-y-1.5 px-1.5 py-2 text-[11px] leading-tight text-black [overflow-wrap:anywhere]">
          <header className="text-center print:break-inside-avoid">
            {logo && <Image src={logo} width={128} height={45} alt={`Logo de ${business.name}`} unoptimized loading="eager" className="mx-auto mb-1 h-[12mm] w-[34mm] max-w-full object-contain" />}
            <h1 className="text-sm leading-tight font-bold">{legalName}</h1>
            {legalName !== business.name && <p>{business.name}</p>}
            {fiscal?.taxId && <p>NIT / ID fiscal {fiscal.taxId}</p>}
            {businessAddress && <p>{businessAddress}</p>}
            {fiscal?.phone && <p>Tel. {fiscal.phone}</p>}
            {fiscal?.email && <p>{fiscal.email}</p>}
            {fiscal?.taxResponsibilities && <p>{fiscal.taxResponsibilities}</p>}
            <p className="mt-1 font-semibold">Comprobante de pedido #{order.id.slice(0, 8).toUpperCase()}</p>
            <time className="block" dateTime={order.created_at.toISOString()}>{dateFormat.format(order.created_at)}</time>
          </header>
          <div className="border-t border-dashed border-black pt-1 print:break-inside-avoid">
            <p className="font-semibold">{fulfillment}{order.table_name ? ` · ${order.table_name}` : ""}</p>
            {order.customer_data?.nombre && <p>Cliente {order.customer_data.nombre}</p>}
            {order.customer_data?.cedula && <p>C.C. {order.customer_data.cedula}</p>}
            {address && <p>{address}</p>}
          </div>
          <section aria-labelledby="receipt-products">
            <h2 id="receipt-products" className="sr-only">Productos</h2>
            <ul className="space-y-1 border-t border-dashed border-black pt-1">
              {items.map((item) => (
                <li key={item.productId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 print:break-inside-avoid">
                  <div>
                    <p>{item.quantity} × {item.name}</p>
                    {item.quantity > 1 && <p className="text-[10px]">{formatMoney(item.unitPrice, currency)} c/u</p>}
                  </div>
                  <p className="text-right font-medium tabular-nums">{formatMoney(itemSubtotal([item]), currency)}</p>
                </li>
              ))}
            </ul>
          </section>
          <footer className="border-t border-dashed border-black pt-1 print:break-inside-avoid">
            <dl>
              {Number(order.shipping) > 0 && (
                <>
                  <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd>{formatMoney(order.subtotal, currency)}</dd></div>
                  <div className="flex justify-between gap-2"><dt>Domicilio</dt><dd>{formatMoney(order.shipping, currency)}</dd></div>
                </>
              )}
              <div className="flex justify-between gap-2 text-xs font-bold"><dt>Total</dt><dd>{formatMoney(order.total, currency)}</dd></div>
            </dl>
            <p className="mt-0.5">{status[order.status] ?? order.status}{payment ? ` · ${payment}` : ""}</p>
            {order.paid_at && <p>Pago registrado {dateFormat.format(order.paid_at)}</p>}
          </footer>
        </article>
      </PrintOrderReceipt>
    </main>
  );
}
