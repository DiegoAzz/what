export const paymentMethodLabels = {
  cash: "Efectivo contra entrega",
  transfer: "Transferencia",
  wompi: "Tarjeta / Wompi",
} as const;

export type PaymentMethod = keyof typeof paymentMethodLabels;
