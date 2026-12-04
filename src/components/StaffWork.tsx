"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Phone } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import { orderFulfillmentLabels } from "@/lib/order-fulfillment";
import type { DriverDelivery, KitchenTicket } from "@/lib/staff-orders";

type Work = { tickets: KitchenTicket[] } | { deliveries: DriverDelivery[] };
const action = "min-h-11 rounded-lg bg-emerald-400 px-4 text-sm font-bold text-slate-950 hover:bg-emerald-300 disabled:opacity-50";

export default function StaffWork({ module }: { module: "kitchen" | "driver" }) {
  const endpoint = module === "kitchen" ? "/api/staff/cocina" : "/api/staff/domiciliario";
  const [work, setWork] = useState<Work | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reading = useRef(0);
  const writing = useRef(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const version = ++reading.current;
    try {
      const response = await fetch(endpoint, { signal, cache: "no-store" });
      const data = await response.json();
      if (version !== reading.current || signal?.aborted) return;
      if (response.status === 403) setWork(null);
      if (!response.ok) throw new Error(data.error || "No pudimos actualizar la lista.");
      setWork(data);
      setError("");
    } catch (cause) {
      if (version === reading.current && !signal?.aborted) setError(cause instanceof Error ? cause.message : "No pudimos actualizar la lista.");
    }
  }, [endpoint]);

  useEffect(() => {
    const abort = new AbortController();
    const refresh = () => void load(abort.signal);
    refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => { abort.abort(); window.clearInterval(timer); };
  }, [load]);

  async function update(body: { orderId: string; roundId?: string | null; status?: "preparing" | "ready" }, success: string) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      await load();
      if (!response.ok) throw new Error(data.error || "No se pudo guardar el cambio.");
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo confirmar el cambio. Revisa la lista actualizada.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const tickets = work && "tickets" in work ? work.tickets : null;
  const deliveries = work && "deliveries" in work ? work.deliveries : null;
  return (
    <section aria-label={module === "kitchen" ? "Pedidos de cocina" : "Entregas asignadas"} className="space-y-3">
      {error && <p role="alert" className="rounded-lg bg-rose-950 p-3 text-sm text-rose-200">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-950 p-3 text-sm text-emerald-200">{notice}</p>}
      {!work && !error && <p role="status" className="text-sm text-slate-400">Cargando…</p>}
      {tickets?.length === 0 && <p className="rounded-xl border border-slate-800 p-4 text-slate-300">No hay pedidos pendientes en cocina.</p>}
      {deliveries?.length === 0 && <p className="rounded-xl border border-slate-800 p-4 text-slate-300">No tienes entregas pendientes.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {tickets?.map((ticket) => {
          const preparing = ticket.status === "preparing";
          const destination = ticket.tableName || (ticket.fulfillment ? orderFulfillmentLabels[ticket.fulfillment] : "Domicilio");
          return <article key={ticket.roundId ?? ticket.orderId} className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
            <header className="flex flex-wrap justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">{destination}{ticket.roundNumber ? ` · Tanda ${ticket.roundNumber}` : ""}</h2>
                <p className="text-xs text-slate-400">Pedido #{ticket.orderId.slice(0, 8).toUpperCase()}</p>
              </div>
              <span className="text-sm font-medium text-emerald-300">{preparing ? "En preparación" : "Pendiente"}</span>
            </header>
            <ul className="space-y-1 text-base text-slate-100">{ticket.items.map((item, index) => <li key={index}>{item}</li>)}</ul>
            {ticket.observations && <p className="whitespace-pre-wrap break-words rounded-lg bg-amber-950/60 p-2 text-sm text-amber-200">{ticket.observations}</p>}
            <button type="button" className={action} disabled={busy} onClick={() => void update(
              { orderId: ticket.orderId, roundId: ticket.roundId, status: preparing ? "ready" : "preparing" },
              preparing ? "Pedido marcado como listo." : "Pedido en preparación.",
            )}>{preparing ? "Marcar listo" : "Empezar preparación"}</button>
          </article>;
        })}
        {deliveries?.map((delivery) => {
          const address = [delivery.address, delivery.city].filter(Boolean).join(", ");
          return <article key={delivery.id} className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4">
            <header>
              <h2 className="text-lg font-bold">Pedido #{delivery.id.slice(0, 8).toUpperCase()}</h2>
              {delivery.name && <p className="text-sm text-slate-300">{delivery.name}</p>}
            </header>
            <p className="break-words text-sm text-slate-200">{address || "Dirección pendiente de confirmar."}</p>
            {delivery.cashDue && <p className="text-sm font-semibold text-amber-200">Recibir en efectivo {formatMoney(delivery.total, delivery.currency)}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm"><MapPin className="size-4" /> Abrir mapa</a>}
              {delivery.phone && <a href={`tel:${delivery.phone}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm"><Phone className="size-4" /> Llamar</a>}
              <button type="button" className={action} disabled={busy} onClick={() => void update({ orderId: delivery.id }, "Entrega registrada.")}>Marcar entregado</button>
            </div>
          </article>;
        })}
      </div>
    </section>
  );
}
