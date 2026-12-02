export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export function itemSubtotal(items: OrderItem[]): number {
  return items.reduce((cents, item) => cents + Math.round(item.unitPrice * 100) * item.quantity, 0) / 100;
}

export function orderProductNames(items: OrderItem[], legacyName: string): string {
  return items.length ? items.map(({ name, quantity }) => `${quantity} × ${name}`).join(", ") : legacyName;
}
