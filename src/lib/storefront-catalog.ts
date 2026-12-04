import { getMenuCategory, menuCategoryKey } from "./menu-categories";

export type StorefrontCategory = { key: string; name: string; count: number; imageUrl: string | null };
export type StorefrontCatalogView = { categories: StorefrontCategory[]; selectedKey: string | null };

export function catalogImageUrl(value: string | null) {
  const url = value?.trim();
  return url && /^(?:https?:\/\/|\/(?![\/\\]))/i.test(url) ? url : null;
}

export function groupStorefrontProducts<T extends { name: string; short_desc: string; menu_category?: string | null; image_url: string | null }>(products: T[]) {
  const grouped = new Map<string, { category: StorefrontCategory; products: T[] }>();
  for (const product of products) {
    const name = getMenuCategory(product);
    const key = menuCategoryKey(name) || "otros";
    let group = grouped.get(key);
    if (!group) {
      group = { category: { key, name, count: 0, imageUrl: null }, products: [] };
      grouped.set(key, group);
    }
    group.products.push(product);
    group.category.count++;
    group.category.imageUrl ??= catalogImageUrl(product.image_url);
  }
  return grouped;
}

export function storefrontCategoryAction(key: string, page = 0) {
  return `CAT_FISICO_C_${encodeURIComponent(key)}:${page}`;
}

export function readStorefrontCategoryAction(action?: string) {
  const match = /^CAT_FISICO_C_([^:]{1,384}):(0|[1-9]\d{0,5})$/.exec(action ?? "");
  if (!match) return null;
  try {
    const key = decodeURIComponent(match[1]);
    const page = Number(match[2]);
    return key && storefrontCategoryAction(key, page) === action ? { key, page } : null;
  } catch {
    return null;
  }
}

export function canSwitchStorefrontCategory(step?: string) {
  return step === "CATALOGO" || step === "DETALLE" || step === "CARRITO" || step === "CARRITO_CANTIDAD";
}
