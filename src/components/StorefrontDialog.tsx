"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export default function StorefrontDialog({ title, onClose, busy = false, wide = false, children }: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }} aria-labelledby={headingId}
      style={{ maxHeight: "min(86dvh, calc(var(--store-height, 100dvh) - 1.5rem))" }}
      className={`fixed inset-0 m-auto w-[calc(100%_-_1.5rem)] overflow-auto rounded-2xl border border-stone-200 bg-white text-[#172c3a] shadow-xl backdrop:bg-[#102330]/65 ${wide ? "max-w-2xl" : "max-w-sm"}`}>
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2">
        <h2 id={headingId} className="text-lg font-bold">{title}</h2>
        <button type="button" aria-label="Cerrar" disabled={busy} onClick={() => dialog.current?.close()}
          className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-stone-100 disabled:opacity-45">
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
