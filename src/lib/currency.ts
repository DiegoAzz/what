export type CurrencyCode = "COP" | "USD" | "MXN" | "PEN" | "EUR";

export const CURRENCY_OPTIONS: Array<{
  code: CurrencyCode;
  label: string;
  locale: string;
  decimals: number;
  step: string;
}> = [
  { code: "COP", label: "COP ($ Pesos Colombianos)", locale: "es-CO", decimals: 0, step: "500" },
  { code: "USD", label: "USD ($ Dólares)", locale: "en-US", decimals: 2, step: "0.5" },
  { code: "MXN", label: "MXN ($ Pesos Mexicanos)", locale: "es-MX", decimals: 0, step: "10" },
  { code: "PEN", label: "PEN (S/ Soles Perú)", locale: "es-PE", decimals: 2, step: "1" },
  { code: "EUR", label: "EUR (€ Euros)", locale: "es-ES", decimals: 2, step: "0.5" },
];

export function isValidCurrency(code: string): code is CurrencyCode {
  return CURRENCY_OPTIONS.some((c) => c.code === code);
}

export function getCurrencyMeta(code?: string | null) {
  return CURRENCY_OPTIONS.find((c) => c.code === code) || CURRENCY_OPTIONS[0];
}

export function formatMoney(amount: string | number, currencyCode?: string | null): string {
  const num = Number(amount || 0);
  const meta = getCurrencyMeta(currencyCode);
  const formatted = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(num);

  if (meta.code === "PEN") return `S/ ${formatted}`;
  if (meta.code === "EUR") return `${formatted} €`;
  return `$${formatted} ${meta.code}`;
}
