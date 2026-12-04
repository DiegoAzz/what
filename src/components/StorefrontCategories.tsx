"use client";

import { useId, useState } from "react";
import { ChevronDown, LayoutGrid } from "lucide-react";
import type { StorefrontCatalogView, StorefrontCategory } from "@/lib/storefront-catalog";

const categoryTiles: Record<string, number> = {
  "pizzas de la casa": 0,
  "pizzas especiales": 1,
  "pizzas de pollo": 2,
  "pizzas con tocineta": 3,
  "pizzas tradicionales": 4,
  "pizzas tradicionales premium": 5,
  entradas: 6,
  "pizza burguer": 7,
  hamburguesas: 8,
  perros: 9,
  asados: 10,
  desgranados: 11,
  picadas: 12,
  bebidas: 13,
  "jugos naturales": 14,
  limonadas: 15,
  "sodas saborizadas": 16,
  cervezas: 17,
  cocteles: 18,
  adicionales: 19,
};

function CategoryPhoto({ category }: { category: StorefrontCategory }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const tile = Object.hasOwn(categoryTiles, category.key) ? categoryTiles[category.key] : undefined;
  if (tile === undefined && category.imageUrl && category.imageUrl !== failedUrl) {
    // Customer catalog images can be served by the store or a configured external host.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={category.imageUrl} alt="" loading="lazy" decoding="async" className="aspect-[25/16] w-full object-cover"
      onError={() => setFailedUrl(category.imageUrl)} />;
  }

  const index = tile ?? 12;
  return <span aria-hidden="true" className="block aspect-[25/16] w-full bg-stone-200 bg-no-repeat"
    style={{ backgroundImage: "url('/menu/categorias.webp')", backgroundSize: "400% 500%",
      backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 25}%` }} />;
}

export function StorefrontCategoryPicker({ catalog, busy, onSelect }: {
  catalog: StorefrontCatalogView; busy: boolean; onSelect: (category: StorefrontCategory | null) => void;
}) {
  const selectId = useId();
  const selected = catalog.categories.find(({ key }) => key === catalog.selectedKey);
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b border-stone-200 bg-white px-3 py-2 sm:gap-3 sm:px-4">
      <span className="grid w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-amber-100 text-[#172c3a]">
        {selected ? <CategoryPhoto category={selected} /> : <LayoutGrid aria-hidden="true" className="m-2 size-5" />}
      </span>
      <label htmlFor={selectId} className="shrink-0 text-xs font-semibold text-slate-700 sm:text-sm">Categoría</label>
      <div className="relative min-w-0 flex-1 sm:max-w-xs">
        <select id={selectId} value={selected?.key ?? ""} disabled={busy}
          onChange={event => onSelect(catalog.categories.find(({ key }) => key === event.target.value) ?? null)}
          className="min-h-10 w-full appearance-none rounded-lg border border-stone-300 bg-stone-50 py-2 pr-8 pl-2.5 text-sm font-semibold text-[#172c3a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-800 disabled:opacity-60">
          <option value="">Todas las categorías</option>
          {catalog.categories.map(category => <option key={category.key} value={category.key}>{category.name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-slate-600" />
      </div>
    </div>
  );
}

export function StorefrontCategoryGallery({ categories, busy, onSelect }: {
  categories: StorefrontCategory[]; busy: boolean; onSelect: (category: StorefrontCategory) => void;
}) {
  return (
    <ul aria-label="Categorías del menú" className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
      {categories.map(category => (
        <li key={category.key} className="min-w-0">
          <button type="button" disabled={busy} onClick={() => onSelect(category)}
            className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-xl border border-stone-200 bg-white text-left text-[#172c3a] hover:border-amber-400 hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-800 disabled:opacity-60">
            <CategoryPhoto category={category} />
            <span className="flex-1 px-2.5 py-2">
              <span className="block leading-tight font-semibold [overflow-wrap:anywhere]">{category.name}</span>
              <span className="mt-1 block text-xs text-slate-600">{category.count} {category.count === 1 ? "producto" : "productos"}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
