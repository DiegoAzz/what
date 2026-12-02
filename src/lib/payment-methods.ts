import type { OrderFulfillment } from "./order-fulfillment";

export const paymentMethodLabels = {
  cash: "Efectivo contra entrega",
  transfer: "Transferencia",
  wompi: "Tarjeta / Wompi",
} as const;

export type PaymentMethod = keyof typeof paymentMethodLabels;

export const transferProviderLabels = {
  nequi: "Nequi",
  bancolombia: "Bancolombia",
  davivienda: "Davivienda",
} as const;

export type TransferProvider = keyof typeof transferProviderLabels;
export type TransferAccounts = Partial<Record<TransferProvider, string>>;
export const transferProviders = Object.keys(transferProviderLabels) as TransferProvider[];
export const maxTransferAccountLength = 500;

export function paymentMethodLabel(method: PaymentMethod, provider?: TransferProvider | null, fulfillment?: OrderFulfillment | null) {
  if (method === "cash" && fulfillment === "pickup") return "Efectivo al recoger";
  if (method === "cash" && fulfillment === "dine_in") return "Efectivo en el local";
  return method === "transfer" && provider
    ? `${paymentMethodLabels.transfer} · ${transferProviderLabels[provider]}`
    : paymentMethodLabels[method];
}
