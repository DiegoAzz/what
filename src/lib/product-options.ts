export const maxProductOptions = 6;
export const maxOptionNameLength = 40;
export const maxOrderCents = 999_999_999_999;
export const maxPreparedQuantity = 99;

export function orderableQuantity(product: { stock: number; track_stock: boolean }) {
  return product.track_stock ? product.stock : maxPreparedQuantity;
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type ProductOption = { id: string; name: string; extraCents: number };

export function readOptionIds(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxProductOptions ||
    !value.every((id): id is string => typeof id === "string" && uuid.test(id))) return null;
  const ids = value.map((id) => id.toLowerCase()).sort();
  return new Set(ids).size === ids.length ? ids : null;
}

export function readProductOptions(value: unknown): ProductOption[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxProductOptions) return null;
  const options: ProductOption[] = [];
  for (const option of value) {
    if (!option || typeof option.id !== "string" || !uuid.test(option.id) ||
      typeof option.name !== "string" || /[\p{Cc}]/u.test(option.name) ||
      !Number.isSafeInteger(option.extraCents) || option.extraCents < 0 || option.extraCents > maxOrderCents) return null;
    const name = option.name.trim().replace(/\s+/g, " ");
    if (!name || name.length > maxOptionNameLength) return null;
    options.push({ id: option.id.toLowerCase(), name, extraCents: option.extraCents });
  }
  if (new Set(options.map(({ id }) => id)).size !== options.length ||
    new Set(options.map(({ name }) => name.toLocaleLowerCase("es"))).size !== options.length) return null;
  return options;
}

export function unitPriceWithOptions(basePrice: string | number, options: readonly ProductOption[]) {
  return (Math.round(Number(basePrice) * 100) + options.reduce((total, option) => total + option.extraCents, 0)) / 100;
}
