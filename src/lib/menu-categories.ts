export const menuCategories = [
  "Entradas",
  "Platos principales",
  "Combos",
  "Bebidas",
  "Postres",
  "Otros",
] as const;

export const maxMenuCategoryLength = 32;

export function menuCategoryKey(label: string) {
  return label.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
}

const categoriesByKey = new Map<string, string>(menuCategories.map((category) => [menuCategoryKey(category), category]));

export function getMenuCategory(product: { menu_category?: string | null; name: string; short_desc: string }): string {
  const explicit = product.menu_category?.trim();
  if (explicit) return categoriesByKey.get(menuCategoryKey(explicit)) ?? explicit;

  const description = menuCategoryKey(product.short_desc);
  if (/^entradas?\s*[·:-]/.test(description)) return "Entradas";
  if (/^bebidas?\s*[·:-]/.test(description)) return "Bebidas";
  if (/^postres?\s*[·:-]/.test(description)) return "Postres";

  const name = menuCategoryKey(product.name);
  if (/^combos?\b/.test(name)) return "Combos";
  if (/^(?:gaseosas?|limonadas?|jugos?|refrescos?|agua|batidos?|cafes?|cervezas?)\b/.test(name)) return "Bebidas";
  if (/^(?:papas a la francesa|empanadas?|patacones?|entradas?)\b/.test(name)) return "Entradas";
  if (/^(?:helados?|brownies?|postres?|flanes?)\b/.test(name)) return "Postres";
  if (/^(?:perros?|hamburguesas?|salchipapas?|pizzas?|sandwich(?:es)?|tacos?|burritos?)\b/.test(name)) return "Platos principales";
  return "Otros";
}
