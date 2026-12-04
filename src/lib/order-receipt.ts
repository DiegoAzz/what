import { query } from "./db";
import { formatMoney } from "./currency";
import type { InvoiceDetails } from "./invoice-details";
import { orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "./order-fulfillment";
import { itemSubtotal, orderItemKey, orderItemLabel, type OrderItem } from "./order-items";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "./payment-methods";

export const receiptIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function receiptFilename(id: string) {
  return `comprobante-${id.slice(0, 8).toUpperCase()}.pdf`;
}

const dateFormat = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota",
});

export async function readOrderReceipt(id: string, businessId: string, customerPhone?: string) {
  const { rows: [order] } = await query<{
    id: string; created_at: Date; paid_at: Date | null; status: string; currency: string | null;
    business_name: string; business_currency: string; store_address: string | null; invoice_details: InvoiceDetails;
    product_id: string; product_name: string; type: "fisico" | "digital"; items: OrderItem[];
    subtotal: string; shipping: string; total: string; fulfillment_mode: OrderFulfillment | null;
    payment_method: PaymentMethod | null; transfer_provider: TransferProvider | null; customer_phone: string;
    customer_data: { nombre?: string; cedula?: string; direccion?: string; ciudad?: string }; table_name: string | null;
    invoice_logo: Buffer | null;
  }>(
    `SELECT o.*, p.name AS product_name, COALESCE(t.name, o.customer_data->>'mesa') AS table_name, logo.png AS invoice_logo,
            b.name AS business_name, b.currency AS business_currency, b.invoice_details, b.store_address
     FROM orders o JOIN products p ON p.id = o.product_id JOIN businesses b ON b.id = o.business_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     LEFT JOIN business_invoice_logos logo ON logo.business_id = o.business_id
     WHERE o.id = $1 AND o.business_id = $2
       AND ($3::text IS NULL OR (o.paid_at IS NOT NULL AND EXISTS (
         SELECT 1 FROM sessions s WHERE s.id = o.session_id AND s.business_id = o.business_id AND s.phone = $3
       )))`,
    [id, businessId, customerPhone ?? null],
  );
  if (!order) return null;

  const fiscal = order.invoice_details;
  const name = fiscal?.legalName || order.business_name;
  const address = [fiscal?.address || order.store_address, fiscal?.city].filter(Boolean).join(", ");
  const currency = order.currency || order.business_currency || "COP";
  const money = (amount: string | number) => formatMoney(amount, currency);
  const mode = order.fulfillment_mode || "delivery";
  const fulfillment = order.type === "digital" ? "Entrega digital" : orderFulfillmentLabels[mode];
  const deliveryAddress = order.type === "fisico" && mode === "delivery"
    ? [order.customer_data?.direccion, order.customer_data?.ciudad].filter(Boolean).join(", ") : "";
  const items = order.items?.length ? order.items : [{
    productId: order.product_id, name: order.product_name, quantity: 1, unitPrice: Number(order.subtotal),
  }];
  const statuses: Record<string, string> = {
    pending: "Pendiente", paid: "Pagado", preparing: "En preparación", ready: orderReadyLabel(mode),
    on_the_way: "En camino", shipped: "Enviado", delivered: orderCompletedLabel(mode), cancelled: "Cancelado",
  };
  const payment = order.payment_method && paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode);
  const paidAt = order.paid_at ? `Pago registrado ${dateFormat.format(order.paid_at)}` : null;

  return {
    id: order.id,
    title: `Comprobante de pedido #${order.id.slice(0, 8).toUpperCase()}`,
    name,
    businessName: order.business_name,
    logo: order.invoice_logo,
    businessLines: [
      name !== order.business_name && order.business_name,
      fiscal?.taxId && `NIT / ID fiscal ${fiscal.taxId}`,
      address,
      fiscal?.phone && `Tel. ${fiscal.phone}`,
      fiscal?.email,
      fiscal?.taxResponsibilities,
    ].filter((line): line is string => Boolean(line)),
    createdAt: order.created_at,
    orderDate: dateFormat.format(order.created_at),
    fulfillment: order.table_name ? `${fulfillment} · ${order.table_name}` : fulfillment,
    customerLines: [
      order.customer_data?.nombre && `Cliente ${order.customer_data.nombre}`,
      order.customer_data?.cedula && `C.C. ${order.customer_data.cedula}`,
      deliveryAddress,
    ].filter((line): line is string => Boolean(line)),
    customerPhone: /^\+?[1-9]\d{6,14}$/.test(order.customer_phone) ? order.customer_phone.replace(/^\+/, "") : null,
    items: items.map((item) => ({
      id: orderItemKey(item),
      label: orderItemLabel(item),
      unit: item.quantity > 1 ? `${money(item.unitPrice)} c/u` : null,
      total: money(itemSubtotal([item])),
    })),
    subtotal: money(order.subtotal),
    shipping: Number(order.shipping) > 0 ? money(order.shipping) : null,
    total: money(order.total),
    status: [statuses[order.status] ?? order.status, payment].filter(Boolean).join(" · "),
    paidAt,
  };
}

export type OrderReceiptData = NonNullable<Awaited<ReturnType<typeof readOrderReceipt>>>;
