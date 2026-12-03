"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export default function InvoicePreviewDialog({ orderId, src, onClose }: { orderId: string; src: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="invoice-preview-title"
      className="fixed inset-0 m-auto h-[min(88dvh,44rem)] w-[calc(100%_-_1rem)] max-w-2xl overflow-hidden rounded-2xl border border-stone-200 bg-stone-100 p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/75 sm:w-[calc(100%_-_2rem)]">
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2">
          <h2 id="invoice-preview-title" className="text-base font-bold">Factura · Pedido #{orderId.slice(0, 8).toUpperCase()}</h2>
          <button type="button" aria-label="Cerrar factura" onClick={() => dialog.current?.close()}
            className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-stone-100">
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        {!loaded && <p role="status" className="px-4 py-2 text-sm text-slate-600">Cargando factura…</p>}
        <iframe title="Factura para impresión POS" src={src} onLoad={() => setLoaded(true)} className="min-h-0 w-full flex-1" />
      </div>
    </dialog>
  );
}
