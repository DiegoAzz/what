"use client";

import { useEffect, useRef } from "react";
import { formatMoney } from "@/lib/currency";
import { itemSubtotal, orderItemKey, orderItemOptions } from "@/lib/order-items";
import { maxOrderObservationsLength } from "@/lib/order-observations";
import type { OrderReviewSummary } from "@/lib/order-review";

export default function OrderReviewDialog({ review, observations, observationsReadOnly, onObservationsChange, busy, error, onBack, onConfirm, onDismiss }: {
  review: OrderReviewSummary;
  observations: string;
  observationsReadOnly?: boolean;
  onObservationsChange: (value: string) => void;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onConfirm: () => void;
  onDismiss?: () => void;
}) {
  const currency = review.currency;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="order-review-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) (onDismiss ?? onBack)();
      }}
      className="fixed inset-0 m-auto max-h-[min(90dvh,38rem)] w-[calc(100%_-_1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/65"
    >
      <div className="space-y-3 px-4 py-4 sm:px-5">
        <header>
          <h2 id="order-review-title" tabIndex={-1} autoFocus className="text-lg font-bold">Revisa tu pedido</h2>
          <p className="text-sm font-medium text-slate-700">{review.fulfillment}</p>
          {review.detail && <p className="whitespace-pre-line text-sm text-slate-600 [overflow-wrap:anywhere]">{review.detail}</p>}
        </header>
        <ul className="divide-y divide-stone-200 border-y border-stone-200">
          {review.items.map((item) => (
            <li key={orderItemKey(item)} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 text-sm">
              <div className="[overflow-wrap:anywhere]">
                {item.quantity} × {item.name}
                {item.options?.length ? <p className="text-xs font-medium text-stone-600">{orderItemOptions(item)}</p> : null}
              </div>
              <span className="text-right tabular-nums">{formatMoney(itemSubtotal([item]), currency)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 text-sm">
          {(review.shipping > 0 || review.shippingPending) && (
            <>
              <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd>{formatMoney(review.subtotal, currency)}</dd></div>
              <div className="flex justify-between gap-2"><dt>Domicilio</dt><dd>{review.shippingPending ? "Por confirmar" : formatMoney(review.shipping, currency)}</dd></div>
            </>
          )}
          <div className="flex justify-between gap-2 font-bold">
            <dt>{review.shippingPending ? "Total de productos" : "Total"}</dt>
            <dd className="text-right tabular-nums">{formatMoney(review.total, currency)}</dd>
          </div>
        </dl>
        <label className="block text-sm font-semibold">
          Observaciones <span className="font-normal text-slate-600">(opcional)</span>
          <textarea
            className="mt-1 block w-full resize-y rounded-xl border border-stone-300 px-3 py-2 text-base font-normal placeholder:text-slate-500 focus:border-emerald-800 focus:outline-emerald-800"
            rows={2}
            maxLength={maxOrderObservationsLength}
            placeholder="Ej. De los dos perros, uno con piña y otro sin cebolla."
            value={observations}
            onChange={(event) => onObservationsChange(event.target.value)}
            disabled={busy}
            readOnly={observationsReadOnly}
          />
        </label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>
      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-stone-200 bg-white p-3 sm:justify-end">
        <button type="button" disabled={busy} onClick={onBack} className="min-h-11 flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 sm:flex-none">Volver a editar</button>
        <button type="button" disabled={busy} onClick={onConfirm} className="min-h-11 flex-1 rounded-xl bg-emerald-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none">
          {busy ? "Enviando…" : "Confirmar y enviar"}
        </button>
      </div>
    </dialog>
  );
}
