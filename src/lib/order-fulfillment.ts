export type OrderFulfillment = "delivery" | "dine_in" | "pickup";
export const checkoutTableStep = "CHECKOUT_MESA";

export const orderFulfillmentLabels: Record<OrderFulfillment, string> = {
  delivery: "Domicilio",
  dine_in: "Comer en el local",
  pickup: "Recoger en el local",
};

export function isLocalFulfillment(mode?: OrderFulfillment | null) {
  return mode === "dine_in" || mode === "pickup";
}

export function orderReadyLabel(mode?: OrderFulfillment | null) {
  if (mode === "pickup") return "Listo para recoger";
  return mode === "dine_in" ? "Listo en el local" : "Listo para despacho";
}

export function orderCompletedLabel(mode?: OrderFulfillment | null) {
  if (mode === "pickup") return "Recogido";
  return mode === "dine_in" ? "Servido" : "Entregado";
}
