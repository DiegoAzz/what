"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

const bogotaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Bogota", dateStyle: "short" });
export const businessExpirationLabel = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short" });

export default function BusinessExpirationDialog({ business, onClose, onSaved }: {
  business: { id: string; name: string; expires_at: string | null };
  onClose: () => void;
  onSaved: (expiration: { expires_at: string; expired: boolean }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [date, setDate] = useState(() => business.expires_at ? bogotaDate.format(new Date(business.expires_at)) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/businesses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: business.id, expiresOn: date }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "No se pudo guardar el vencimiento.");
        return;
      }
      onSaved(result);
    } catch {
      setError("No se pudo guardar el vencimiento. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }} aria-labelledby={headingId}
      className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-md overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-xl backdrop:bg-black/70 sm:p-5">
      <form onSubmit={save} className="space-y-4">
        <div>
          <h2 id={headingId} className="text-lg font-bold">Editar vencimiento</h2>
          <p className="break-words text-sm text-slate-300">{business.name}</p>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Fecha de vencimiento
          <input type="date" required max="9999-12-31" value={date} disabled={busy} onChange={(event) => setDate(event.target.value)}
            className="min-h-11 rounded-lg border border-slate-700 bg-slate-950 px-3 text-base scheme-dark" />
        </label>
        <p className="text-xs text-slate-300">El acceso vence al terminar la fecha elegida, hora de Colombia.</p>
        <button type="button" disabled={busy} onClick={() => setDate(bogotaDate.format(Date.now() + 30 * 24 * 60 * 60 * 1000))}
          className="min-h-11 rounded-lg border border-slate-700 px-3 text-sm font-semibold text-emerald-300 hover:bg-slate-800 disabled:opacity-50">
          30 días desde hoy
        </button>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="min-h-11 rounded-lg border border-slate-700 px-4 text-sm font-semibold disabled:opacity-50">Cancelar</button>
          <button type="submit" disabled={busy || !date} className="min-h-11 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50">
            {busy ? "Guardando…" : "Guardar fecha"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
