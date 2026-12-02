import Link from "next/link";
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
  dateStyle: "medium",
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
    customer_data: { nombre?: string; direccion?: string; ciudad?: string }; table_name: string | null;
  }>(
    `SELECT o.*, p.name AS product_name, t.name AS table_name
     FROM orders o JOIN products p ON p.id = o.product_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     WHERE o.id = $1 AND o.business_id = $2`,
    [id, businessId]
  );
  if (!order) notFound();

  const business = ctx.business;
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

  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-4 text-slate-900 sm:px-6 sm:py-8 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto w-full max-w-xl">
        <nav aria-label="Acciones del comprobante" className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Link href={`/dashboard?businessId=${businessId}&tab=orders`} className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-sky-900 underline">Volver a Pedidos</Link>
          <PrintOrderReceipt />
        </nav>
        <article className="space-y-4 rounded-2xl border border-stone-300 bg-white p-4 sm:p-6 print:space-y-2 print:rounded-none print:border-0 print:p-0 print:text-xs print:leading-tight">
          <header className="space-y-1 print:break-inside-avoid">
            <p className="text-xs font-semibold tracking-wide text-slate-600">Comprobante interno de pedido</p>
            <h1 className="text-xl font-bold [overflow-wrap:anywhere] print:text-base">{business.name}</h1>
            {business.store_address && <p className="text-sm [overflow-wrap:anywhere] print:text-xs">{business.store_address}</p>}
            <p className="pt-1 text-sm font-semibold print:text-xs">Pedido #{order.id.slice(0, 8).toUpperCase()}</p>
            <time className="block text-xs text-slate-700" dateTime={order.created_at.toISOString()}>{dateFormat.format(order.created_at)}</time>
          </header>
          <dl className="space-y-1 border-y border-stone-300 py-3 text-sm [overflow-wrap:anywhere] print:py-1 print:text-xs">
            <div><dt className="inline font-semibold">Modalidad</dt> <dd className="inline">{fulfillment}{order.table_name ? ` · ${order.table_name}` : ""}</dd></div>
            {order.customer_data?.nombre && <div><dt className="inline font-semibold">Cliente</dt> <dd className="inline">{order.customer_data.nombre}</dd></div>}
            {address && <div><dt className="inline font-semibold">Entrega</dt> <dd className="inline">{address}</dd></div>}
            <div><dt className="inline font-semibold">Estado</dt> <dd className="inline">{status[order.status] ?? order.status}</dd></div>
            {payment && <div><dt className="inline font-semibold">Método de pago</dt> <dd className="inline">{payment}</dd></div>}
            {order.paid_at && <div><dt className="inline font-semibold">Pago registrado</dt> <dd className="inline">{dateFormat.format(order.paid_at)}</dd></div>}
          </dl>
          <section aria-labelledby="receipt-products">
            <h2 id="receipt-products" className="mb-1 text-sm font-bold">Productos</h2>
            <ul className="divide-y divide-stone-200">
              {items.map((item) => (
                <li key={item.productId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 text-sm print:break-inside-avoid print:py-1 print:text-xs">
                  <div className="[overflow-wrap:anywhere]">
                    <p>{item.quantity} × {item.name}</p>
                    <p className="text-xs text-slate-600">{formatMoney(item.unitPrice, currency)} por unidad</p>
                  </div>
                  <p className="text-right font-medium tabular-nums">{formatMoney(itemSubtotal([item]), currency)}</p>
                </li>
              ))}
            </ul>
          </section>
          <dl className="space-y-1 border-t border-stone-300 pt-3 text-sm print:break-inside-avoid print:pt-1 print:text-xs">
            <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd>{formatMoney(order.subtotal, currency)}</dd></div>
            {Number(order.shipping) > 0 && <div className="flex justify-between gap-2"><dt>Domicilio</dt><dd>{formatMoney(order.shipping, currency)}</dd></div>}
            <div className="flex justify-between gap-2 pt-1 font-bold"><dt>Total registrado</dt><dd>{formatMoney(order.total, currency)}</dd></div>
          </dl>
          <footer className="border-t border-stone-300 pt-2 text-xs text-slate-600 [overflow-wrap:anywhere]">
            Referencia {order.id}
          </footer>
        </article>
      </div>
    </main>
  );
}
