import type { OrderFulfillment } from "./order-fulfillment";
import type { OrderItem } from "./order-items";

export const orderReviewStep = "CHECKOUT_REVISAR_PEDIDO";

export interface OrderReviewSummary {
  items: OrderItem[];
  currency: string;
  subtotal: number;
  shipping: number;
  total: number;
  shippingPending: boolean;
  fulfillment: string;
  detail?: string;
}

export interface CheckoutReview extends OrderReviewSummary {
  id: string;
  fulfillmentMode: OrderFulfillment;
  observations?: string | null;
}

export function readCheckoutReview(step: string, value: unknown): CheckoutReview | null {
  if (step !== orderReviewStep || typeof value !== "string") return null;
  try {
    return JSON.parse(value) as CheckoutReview;
  } catch {
    return null;
  }
}

export function reviewAction(id: string, action: "ENVIAR" | "VOLVER") {
  return `REVISION_${action}_${id}`;
}
