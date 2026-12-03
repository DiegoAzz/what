"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/currency";
import { unitPriceWithOptions, type ProductOption } from "@/lib/product-options";

export default function ProductOrderPicker({ options = [], basePrice, currency, available, busy, label, onAdd }: {
  options?: ProductOption[];
  basePrice?: string;
  currency: string;
  available?: number;
  busy: boolean;
  label: string;
  onAdd: (quantity: number, optionIds: string[]) => boolean | Promise<boolean>;
}) {
  const [quantity, setQuantity] = useState("1");
  const [checked, setChecked] = useState<string[]>([]);
  const selected = options.filter(({ id }) => checked.includes(id));
  const count = Number(quantity);

  return (
    <form className="min-w-0 space-y-2" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !Number.isSafeInteger(count) || count < 1 || (available !== undefined && count > available)) return;
      if (await onAdd(count, selected.map(({ id }) => id))) {
        setQuantity("1");
        setChecked([]);
      }
    }}>
      {options.length > 0 && (
        <fieldset disabled={busy || available === 0} className="space-y-1 rounded-lg border border-stone-200 px-2 pb-2">
          <legend className="px-1 text-xs font-semibold">Opciones por unidad</legend>
          {options.map(({ id, name, extraCents }) => (
            <label key={id} className="flex min-h-9 flex-wrap items-center gap-x-2 rounded-md px-1 py-1 text-sm hover:bg-stone-100">
              <input type="checkbox" checked={checked.includes(id)}
                onChange={(event) => setChecked(event.target.checked ? [...checked, id] : checked.filter((item) => item !== id))}
                className="size-4 shrink-0 accent-emerald-800" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
              <span className="text-xs text-stone-600">{extraCents ? `+ ${formatMoney(extraCents / 100, currency)}` : "Gratis"}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold">
          Cantidad
          <input type="number" min={1} max={available ? available : undefined} step={1} required disabled={busy || available === 0}
            inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)}
            className="mt-1 block min-h-10 w-16 rounded-lg border border-stone-300 px-1 text-center text-base font-normal" />
        </label>
        <button type="submit" disabled={busy || available === 0} className="min-h-10 rounded-lg bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{label}</button>
      </div>
      {options.length > 0 && basePrice !== undefined && (
        <p className="text-sm font-semibold text-emerald-900">Subtotal {formatMoney(unitPriceWithOptions(basePrice, selected) * (Number.isSafeInteger(count) && count > 0 ? count : 0), currency)}</p>
      )}
    </form>
  );
}
