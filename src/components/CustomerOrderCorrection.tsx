"use client";

import { useEffect, useState } from "react";

export type OrderCorrection = { until: string | null; reorderHref: string; roundId?: string };

const linkStyle = "inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-3 text-xs font-semibold hover:bg-slate-800";

export default function CustomerOrderCorrection({ orderId, correction, status, onCancelled }: {
  orderId: string; correction: OrderCorrection; status: string; onCancelled: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState("");
  const remaining = correction.until ? Math.max(0, Math.ceil((Date.parse(correction.until) - now) / 1000)) : 0;
  const allowed = status === "pending" && remaining > 0 && !cancelled;
  const subject = correction.roundId ? "tanda" : "pedido";

  useEffect(() => {
    if (!allowed) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [allowed]);

  async function cancel() {
    if (busy || !allowed) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/public/pedido/${orderId}/cancelar`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roundId: correction.roundId }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error || "No se pudo completar la cancelación.");
        setConfirming(false);
        onCancelled();
        return;
      }
      setCancelled(true);
      onCancelled();
    } catch {
      setError("Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  if (cancelled || status === "cancelled") {
    return <a href={correction.reorderHref} className={linkStyle}>Volver al menú y pedir de nuevo</a>;
  }
  if (status === "delivered") return null;

  return (
    <div id="corregir-pedido" className="space-y-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs">
      <h3 className="font-semibold text-slate-100">{correction.roundId ? "¿Te equivocaste en esta tanda?" : "¿Te equivocaste en el pedido?"}</h3>
      {allowed ? (
        <>
          <p className="text-slate-300">
            Tiempo para cancelar {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}. Si el negocio empieza a prepararlo o inicia el cobro, deberá gestionar el cambio.
          </p>
          {confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-slate-200">{correction.roundId ? "Solo se quitarán los productos de esta tanda." : "Confirma la cancelación para poder hacer un pedido nuevo."}</span>
              <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={linkStyle}>Conservar {subject}</button>
              <button type="button" disabled={busy} onClick={() => void cancel()}
                className="min-h-11 rounded-lg bg-rose-700 px-3 font-semibold text-white hover:bg-rose-600 disabled:opacity-60">
                {busy ? "Cancelando…" : "Confirmar cancelación"}
              </button>
            </div>
          ) : <button type="button" onClick={() => setConfirming(true)} className={linkStyle}>Cancelar {subject}</button>}
        </>
      ) : (
        <>
          <p className="text-slate-300">Consulta con el negocio si aún puede corregir el pedido.</p>
          <a href={correction.reorderHref} className={linkStyle}>{correction.reorderHref.startsWith("/mesa/") ? "Volver al menú para preguntar" : "Volver a la tienda para hablar con un asesor"}</a>
        </>
      )}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
    </div>
  );
}
