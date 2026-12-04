import { unitPriceWithOptions, type ProductOption } from "./product-options";

export interface OrderItem {
  lineId?: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  options?: ProductOption[];
  reservedStock?: boolean;
}

export type CartItem = { productId: string; quantity: number; optionIds?: string[] };

export function cartItemKey({ productId, optionIds = [] }: Pick<CartItem, "productId" | "optionIds">) {
  return [productId, ...[...optionIds].sort()].join("_");
}

export function orderItemKey(item: OrderItem) {
  return item.lineId ?? cartItemKey({ productId: item.productId, optionIds: item.options?.map(({ id }) => id) });
}

export function resolveOrderItem(product: { id: string; name: string; price: string; order_options?: ProductOption[] }, selection: CartItem): OrderItem | null {
  const ids = selection.optionIds ?? [];
  const options = (product.order_options ?? []).filter(({ id }) => ids.includes(id));
  if (options.length !== ids.length) return null;
  options.sort((a, b) => a.id.localeCompare(b.id));
  return {
    productId: product.id, name: product.name, quantity: selection.quantity,
    unitPrice: unitPriceWithOptions(product.price, options),
    ...(options.length ? { options } : {}),
  };
}

export function orderItemOptions(item: OrderItem) {
  return item.options?.map(({ name }) => name).join(", ") ?? "";
}

export function orderItemLabel(item: OrderItem) {
  const options = orderItemOptions(item);
  return `${item.quantity} × ${item.name}${options ? ` (${options})` : ""}`;
}

export function itemSubtotal(items: OrderItem[]): number {
  return items.reduce((cents, item) => cents + Math.round(item.unitPrice * 100) * item.quantity, 0) / 100;
}

export function orderProductNames(items: OrderItem[], legacyName: string): string {
  return items.length ? items.map(orderItemLabel).join(", ") : legacyName;
}
