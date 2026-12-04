import { cookies } from "next/headers";
import type { PoolClient } from "pg";
import type { OrderItem } from "./order-items";
import { storefrontIdentity } from "./storefront-server";

export const customerCancellationMinutes = 2;
const cancellationWindow = `INTERVAL '${customerCancellationMinutes} minutes'`;

export const customerCancellationDeadline = `o.created_at + ${cancellationWindow}`;
export const customerCancellationAllowed = `o.type = 'fisico' AND NOT o.is_table_bill AND o.status = 'pending' AND o.paid_at IS NULL
  AND (o.payment_method IS NULL OR o.payment_method = 'cash')
  AND (${customerCancellationDeadline}) > clock_timestamp()
  AND NOT EXISTS (SELECT 1 FROM order_receipt_alerts a WHERE a.order_id = o.id)`;

export function tableOrderCancellationCookie(orderId: string) {
  return `what_table_order_${orderId}`;
}

export function tableOrderCancellationCookieOptions(orderId: string) {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const,
    maxAge: (customerCancellationMinutes + 3) * 60, path: `/api/public/pedido/${orderId}` };
}

export async function customerOwnsTrackedOrder(order: {
  id: string; business_id: string; customer_phone: string; table_request_id: string | null;
}) {
  if (order.table_request_id) {
    return (await cookies()).get(tableOrderCancellationCookie(order.id))?.value === order.table_request_id;
  }
  if (!order.customer_phone.startsWith("web:")) return false;
  return (await storefrontIdentity(order.business_id))?.phone === order.customer_phone;
}

export async function restoreReservedTableStock(client: PoolClient, businessId: string, items: OrderItem[]) {
  for (const item of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
    if (item.reservedStock === false) continue;
    await client.query("UPDATE products SET stock = stock + $2 WHERE id = $1 AND business_id = $3",
      [item.productId, item.quantity, businessId]);
  }
}
