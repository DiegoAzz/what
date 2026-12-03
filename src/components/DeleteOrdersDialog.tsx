"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { orderPurgeConfirmation, type OrderDeletionTarget } from "@/lib/order-deletion";

export default function DeleteOrdersDialog({ business, target, onClose, onDeleted }: {
  business: { id: string; name: string };
  target: OrderDeletionTarget;
  onClose: () => void;
  onDeleted: (count: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const impactId = useId();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(target.scope === "all" ? target.count : 1);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const all = target.scope === "all";
  const title = all ? "Vaciar pedidos" : `Eliminar pedido #${target.id.slice(0, 8).toUpperCase()}`;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const required = new FormData(form);
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/client/orders/eliminar", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: business.id,
          scope: target.scope,
          password: required.get("password"),
          ...(target.scope === "all"
            ? { confirmation, expectedCount: count }
            : { orderId: target.id }),
        }),
      });
      const result = await response.json().catch(() => null);
      if (response.status === 409 && typeof result?.count === "number") {
        setCount(result.count);
        setConfirmation("");
      }
      if (!response.ok) throw new Error(result?.error || "No se pudo eliminar el pedido.");
      onDeleted(result.deleted);
    } catch (cause) {
      const password = form.elements.namedItem("password") as HTMLInputElement | null;
      if (password) password.value = "";
      setError(cause instanceof Error ? cause.message : "No se pudo eliminar el pedido.");
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }

  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(event) => { if (submitting.current) event.preventDefault(); }}
      aria-labelledby={headingId} aria-describedby={impactId}
      className="fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-md overflow-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-xl backdrop:bg-black/70 sm:p-5">
      <form onSubmit={remove} className="space-y-4">
        <div className="space-y-1">
          <h2 id={headingId} className="flex items-center gap-2 text-lg font-bold"><Trash2 className="size-5 shrink-0 text-rose-300" aria-hidden="true" />{title}</h2>
          <p className="break-words text-sm text-slate-300">{business.name}</p>
        </div>
        <p id={impactId} className="rounded-lg border border-rose-500/40 bg-rose-950/45 p-3 text-sm text-rose-100">
          {all ? `${count === 1 ? "Se eliminará 1 pedido" : `Se eliminarán ${count} pedidos`} de este negocio, incluidas las facturas y los enlaces de rastreo asociados.`
            : "Se eliminará el pedido junto con su factura y su enlace de rastreo."} La eliminación es permanente.
        </p>
        {all && (
          <label className="grid gap-1 text-sm font-medium">
            Escribe {orderPurgeConfirmation}
            <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required autoComplete="off"
              disabled={busy} className="min-h-11 rounded-lg border border-slate-700 bg-slate-950 px-3 text-base" />
          </label>
        )}
        <label className="grid gap-1 text-sm font-medium">
          Contraseña del panel
          <input name="password" type="password" autoComplete="current-password" required disabled={busy}
            className="min-h-11 rounded-lg border border-slate-700 bg-slate-950 px-3 text-base" />
        </label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="min-h-11 rounded-lg border border-slate-700 px-4 text-sm font-semibold disabled:opacity-50">Cancelar</button>
          <button type="submit" disabled={busy || (all && (count === 0 || confirmation !== orderPurgeConfirmation))}
            className="min-h-11 rounded-lg bg-rose-600 px-4 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50">
            {busy ? "Eliminando…" : all ? "Vaciar pedidos" : "Eliminar pedido"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
