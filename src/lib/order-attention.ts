import type { OrderItem } from "./order-items";
import type { OrderFulfillment } from "./order-fulfillment";
import type { PaymentMethod, TransferProvider } from "./payment-methods";

export const orderAttentionGroups = [
  ["all", "Todos"],
  ["payments", "Pagos"],
  ["kitchen", "Cocina"],
  ["service", "Servicio y entrega"],
] as const;

export type OrderAttentionGroup = (typeof orderAttentionGroups)[number][0];
export type OrderAttentionCounts = Record<OrderAttentionGroup, number>;
export type OrderAttentionAction = "verify_payment" | "collect" | "prepare" | "ready" | "dispatch" | "complete" | "serve_table";

export function readyTableRoundsLabel(count: number) {
  return count === 1 ? "1 tanda lista para servir" : `${count} tandas listas para servir`;
}

export type OrderPanelAlert = { id: string; table_name: string | null; total: string; currency: string; is_table_bill?: boolean };
export type OrderPanelAlerts = { count: number; latest: OrderPanelAlert | null };

export type OrderPagination = { page: number; pages: number; total: number; perPage: number };

export interface DashboardOrder {
  id: string;
  table_name: string | null;
  restaurant_table_id: string | null;
  table_request_id: string | null;
  is_table_bill?: boolean;
  ready_rounds?: number;
  product_name: string;
  items?: OrderItem[];
  observations?: string | null;
  receipt_id: string | null;
  customer_phone: string;
  type: "digital" | "fisico";
  total: string;
  status: string;
  payment_method: PaymentMethod | null;
  fulfillment_mode: OrderFulfillment | null;
  transfer_provider: TransferProvider | null;
  paid_at: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  delivery_driver_id?: string | null;
  customer_data: Record<string, string>;
  created_at: string;
  panel_alert_at?: string | null;
  panel_reviewed_at?: string | null;
  next_action?: OrderAttentionAction;
  attention_since?: string;
}
