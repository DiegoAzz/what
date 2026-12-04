import { orderItemKey, type OrderItem } from "./order-items";

export type TableRoundStatus = "pending" | "preparing" | "ready" | "delivered" | "cancelled";
export type TablePaymentMethod = "cash" | "transfer" | "card";
export type TableBillAllocation = { lineId: string; quantity: number };
export type TableBillPayment = {
  id: string; amountCents: number; payer: string | null; method: TablePaymentMethod; allocations: TableBillAllocation[]; createdAt: string;
};
export type TableBillRound = {
  id: string; items: OrderItem[]; observations: string | null; orderedBy: string | null; status: TableRoundStatus; createdAt: string;
};
export type TableBill = {
  id: string; tableId: string; tableName: string; currency: string; total: number; revision: number;
  paidAt: string | null; requestedAt: string | null; status: string;
  rounds: TableBillRound[]; payments: TableBillPayment[];
};

export const tablePaymentLabels: Record<TablePaymentMethod, string> = {
  cash: "Efectivo", transfer: "Transferencia", card: "Tarjeta",
};

export function centsForUnits(item: Pick<OrderItem, "unitPrice">, quantity: number) {
  return Math.round(item.unitPrice * 100) * quantity;
}

export function remainingTableItems(items: OrderItem[], payments: Pick<TableBillPayment, "allocations">[]) {
  const paid = new Map<string, number>();
  for (const payment of payments) {
    for (const { lineId, quantity } of payment.allocations) paid.set(lineId, (paid.get(lineId) ?? 0) + quantity);
  }
  return items.flatMap((item) => {
    const lineId = orderItemKey(item);
    const quantity = item.quantity - (paid.get(lineId) ?? 0);
    return quantity > 0 ? [{ ...item, lineId, quantity }] : [];
  });
}
