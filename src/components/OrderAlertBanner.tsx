import { Bell, Check, ExternalLink } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import type { OrderPanelAlert } from "@/lib/order-attention";

export default function OrderAlertBanner({ alert, count, busy, onOpen, onReview }: {
  alert: OrderPanelAlert;
  count: number;
  busy: boolean;
  onOpen: (id: string) => void;
  onReview: (id: string) => Promise<void>;
}) {
  return (
    <section aria-label="Avisos de pedidos" className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-100">
      <div role="status" className="flex items-center gap-2">
        <span className="relative shrink-0">
          <Bell aria-hidden="true" className="size-4" />
          <span aria-hidden="true" className="absolute -right-1 -top-1 size-2 animate-pulse rounded-full bg-amber-300 motion-reduce:animate-none" />
        </span>
        <p><strong>{alert.is_table_bill ? "Actividad en comanda" : count === 1 ? "Pedido nuevo" : `${count} pedidos nuevos`}</strong> · #{alert.id.slice(0, 8).toUpperCase()}
          {alert.table_name ? ` · ${alert.table_name}` : ""} · {formatMoney(alert.total, alert.currency)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onOpen(alert.id)} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-amber-300 px-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-200">
          {alert.is_table_bill ? "Ver comanda" : "Ver pedido"} <ExternalLink aria-hidden="true" className="size-3.5" />
        </button>
        <button type="button" disabled={busy} onClick={() => void onReview(alert.id)} className="flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-500/40 px-2.5 text-xs font-semibold hover:bg-amber-500/15 disabled:opacity-55">
          <Check aria-hidden="true" className="size-3.5" /> Marcar revisado
        </button>
      </div>
    </section>
  );
}
