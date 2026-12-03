"use client";

import { Search, X } from "lucide-react";
import {
  defaultOrderListFilters, orderModeOptions, orderPaymentOptions, orderStatusOptions, type OrderListFilters,
} from "@/lib/order-list-filters";

const itemStyle = "min-h-10 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-sm focus:border-emerald-400 focus:outline-none";
const selects = [
  { field: "status", label: "Estado", any: "Todos", options: orderStatusOptions },
  { field: "payment", label: "Forma de pago", any: "Todas", options: orderPaymentOptions },
  { field: "mode", label: "Modalidad", any: "Todas", options: orderModeOptions },
] as const;

export default function OrderListFilterForm({ value, onChange, onSearch, loading }: {
  value: OrderListFilters;
  onChange: (next: OrderListFilters) => void;
  onSearch: (next: OrderListFilters) => void;
  loading: boolean;
}) {
  const hasInput = Object.values(value).some(Boolean);
  return (
    <form aria-label="Buscar y filtrar pedidos" onSubmit={(event) => {
      event.preventDefault();
      onSearch(value);
    }} className="space-y-2 border-b border-slate-800 p-3">
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-40 flex-1">
          <span className="sr-only">Buscar pedidos</span>
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-slate-400" />
          <input
            type="search"
            placeholder="Pedido, cliente, producto o mesa"
            className={`${itemStyle} pl-9`}
            maxLength={120}
            value={value.search}
            onChange={(event) => onChange({ ...value, search: event.target.value })}
          />
        </label>
        <button type="submit" className="min-h-10 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-slate-950 disabled:opacity-50" disabled={loading}>Buscar</button>
        {hasInput && (
          <button
            type="button"
            disabled={loading}
            onClick={() => { onChange(defaultOrderListFilters); onSearch(defaultOrderListFilters); }}
            className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          ><X className="size-4" /> Limpiar</button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <label className="grid min-w-0 gap-1 text-xs text-slate-300">
          Desde
          <input type="date" className={itemStyle} value={value.from} max={value.to || undefined} onChange={(event) => onChange({ ...value, from: event.target.value })} />
        </label>
        <label className="grid min-w-0 gap-1 text-xs text-slate-300">
          Hasta
          <input type="date" className={itemStyle} value={value.to} min={value.from || undefined} onChange={(event) => onChange({ ...value, to: event.target.value })} />
        </label>
        {selects.map(({ field, label, any, options }) => (
          <label key={field} className="grid min-w-0 gap-1 text-xs text-slate-300">
            {label}
            <select className={itemStyle} value={value[field]} onChange={(event) => onChange({ ...value, [field]: event.target.value })}>
              <option value="">{any}</option>
              {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        ))}
      </div>
    </form>
  );
}
