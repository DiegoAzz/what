import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { formatMoney } from "@/lib/currency";
import { query } from "@/lib/db";
import { itemSubtotal, orderItemKey, orderItemLabel, type OrderItem } from "@/lib/order-items";
import { receiptReviewUrl } from "@/lib/payment-review-link";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import { orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { requireClientBusiness } from "@/lib/tenant";
import ReceiptReviewActions from "@/components/ReceiptReviewActions";

export default async function PaymentReview({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ businessId?: string }>;
}) {
  const { id } = await params;
  const { businessId } = await searchParams;
  if (!businessId || !receiptReviewUrl(id, businessId)) notFound();
  if (!await getSessionUser()) redirect(`/?pedido=${id}&businessId=${businessId}`);
  const ctx = await requireClientBusiness(businessId);
  if (ctx?.business.id !== businessId) notFound();

  const { rows: [order] } = await query<{
    id: string; receipt_id: string; product_name: string; items: OrderItem[];
    payment_method: PaymentMethod | null; transfer_provider: TransferProvider | null;
    fulfillment_mode: OrderFulfillment | null;
    total: string; subtotal: string; shipping: string; status: string; customer_data: { nombre?: string };
  }>(
    `SELECT o.id, a.receipt_id, p.name AS product_name, o.items, o.total, o.subtotal, o.shipping, o.status, o.customer_data,
            o.payment_method, o.transfer_provider, o.fulfillment_mode
     FROM orders o JOIN order_receipt_alerts a ON a.order_id = o.id JOIN products p ON p.id = o.product_id
     WHERE o.id = $1 AND o.business_id = $2`,
    [id, businessId]
  );
  if (!order || !ctx.business.slug) notFound();

  const imageUrl = `/api/tienda/${encodeURIComponent(ctx.business.slug)}/comprobante/${order.receipt_id}`;
  const currency = ctx.business.currency || "COP";
  const status = order.status === "pending" ? "Pendiente de validar" : ({
    paid: "Pagado", preparing: "En preparación", ready: orderReadyLabel(order.fulfillment_mode), on_the_way: "En camino", shipped: "Enviado",
    delivered: orderCompletedLabel(order.fulfillment_mode), cancelled: "Cancelado",
  } as Record<string, string>)[order.status] || order.status;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6 md:py-9">
      <Link href={`/dashboard?businessId=${businessId}`} className="text-sm text-sky-300 underline">Volver al panel</Link>
      <header className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <p className="text-sm text-slate-300">{ctx.business.name}</p>
        <h1 className="text-xl font-bold">Pedido #{order.id.slice(0, 8).toUpperCase()}</h1>
        <p className="mt-1 text-sm text-amber-300">{status}</p>
        {order.fulfillment_mode && <p className="mt-1 text-sm text-slate-300">{orderFulfillmentLabels[order.fulfillment_mode]}</p>}
        {order.payment_method && <p className="mt-1 text-sm text-slate-300">{paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode)}</p>}
      </header>
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="mb-2 font-semibold">Resumen del pedido</h2>
        {order.customer_data?.nombre && <p className="mb-2 text-sm text-slate-300">{order.customer_data.nombre}</p>}
        {order.items.length ? (
          <ul className="space-y-2 text-sm">
            {order.items.map((item) => (
              <li key={orderItemKey(item)} className="flex justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">{orderItemLabel(item)}</span><span className="shrink-0">{formatMoney(itemSubtotal([item]), currency)}</span>
              </li>
            ))}
          </ul>
        ) : <p>{order.product_name}</p>}
        <div className="mt-3 border-t border-slate-700 pt-3 text-sm">
          <p>Subtotal {formatMoney(order.subtotal, currency)}</p>
          {Number(order.shipping) > 0 && <p>Domicilio {formatMoney(order.shipping, currency)}</p>}
          <p className="mt-1 font-bold text-emerald-300">Total {formatMoney(order.total, currency)}</p>
        </div>
      </section>
      <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="font-semibold">Comprobante de pago</h2>
        <a href={imageUrl} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt="Comprobante de pago" className="mx-auto max-h-[65vh] max-w-full rounded-lg object-contain" />
        </a>
        {order.status === "pending" && <ReceiptReviewActions businessId={businessId} orderId={order.id} />}
      </section>
    </main>
  );
}
