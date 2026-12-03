import type { OrderFulfillment } from "./order-fulfillment";

export const orderTrackingIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function awaitingOrderReady(status: string) {
  return status === "pending" || status === "paid" || status === "preparing";
}

export function orderReadyNotice(fulfillment: OrderFulfillment | null) {
  if (fulfillment === "pickup") return "Ya puedes pasar al local a recogerlo.";
  if (fulfillment === "dine_in") return "Tu pedido está listo para servir en tu mesa.";
  return "Tu pedido está listo para despacho. Te avisaremos cuando salga el domiciliario.";
}
