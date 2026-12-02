export type OrderFulfillment = "delivery" | "dine_in";

export const orderFulfillmentLabels: Record<OrderFulfillment, string> = {
  delivery: "Domicilio",
  dine_in: "Comer en el local",
};
