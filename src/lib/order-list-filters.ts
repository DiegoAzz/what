export const orderStatusOptions = [
  ["pending", "Pendiente"], ["paid", "Pagado"], ["preparing", "En cocina"], ["ready", "Listo"],
  ["on_the_way", "En camino"], ["shipped", "Enviado"], ["delivered", "Entregado o servido"], ["cancelled", "Cancelado"],
] as const;

export const orderPaymentOptions = [
  ["cash", "Efectivo"], ["transfer", "Transferencia"], ["nequi", "Nequi"],
  ["bancolombia", "Bancolombia"], ["davivienda", "Davivienda"], ["wompi", "Pago en línea"], ["unset", "Por definir"],
] as const;

export const orderModeOptions = [
  ["delivery", "Domicilio"], ["pickup", "Recoger en el local"], ["dine_in", "Comer en el local"], ["digital", "Digital"],
] as const;

export const defaultOrderListFilters = { search: "", from: "", to: "", status: "", payment: "", mode: "" };
export type OrderListFilters = typeof defaultOrderListFilters;

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(value);
}

export function readOrderListFilters(params: URLSearchParams): OrderListFilters | null {
  const search = (params.get("search") ?? "").trim().replace(/^#/, "").trim();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const status = params.get("status") ?? "";
  const payment = params.get("payment") ?? "";
  const mode = params.get("mode") ?? "";
  if (search.length > 120 || search.includes("\0") || (from && !validDate(from)) || (to && !validDate(to))
    || (from && to && from > to)
    || (status && !orderStatusOptions.some(([value]) => value === status))
    || (payment && !orderPaymentOptions.some(([value]) => value === payment))
    || (mode && !orderModeOptions.some(([value]) => value === mode))) return null;
  return { search, from, to, status, payment, mode };
}
