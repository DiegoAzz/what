"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

const paperPreference = "what-pos-paper-width";

export default function PrintOrderReceipt({ backHref, downloadHref, whatsappHref, children }: {
  backHref?: string;
  downloadHref?: string;
  whatsappHref?: string;
  children: ReactNode;
}) {
  const [paper, setPaper] = useState<58 | 80>(80);
  const ticket = useRef<HTMLDivElement>(null);
  const printRules = useRef<HTMLStyleElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(paperPreference) === "58") setPaper(58);
      } catch {
        // Si el navegador bloquea el almacenamiento, se puede escoger el ancho en esta vista.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const content = ticket.current;
    const rules = printRules.current;
    if (!content || !rules) return;
    const measure = () => {
      const heightMm = Math.max(35, Math.ceil(content.getBoundingClientRect().height * 25.4 / 96) + 2);
      rules.textContent = `@page { size: ${paper}mm ${heightMm}mm; margin: 0; }`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    window.addEventListener("beforeprint", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", measure);
    };
  }, [paper]);

  return (
    <>
      <style ref={printRules} />
      <nav aria-label="Acciones de impresión POS"
        className={`mx-auto mb-3 flex max-w-xl flex-wrap items-center justify-between gap-2 print:hidden ${!backHref ? "sticky top-0 z-10 border-b border-stone-200 bg-stone-100 pb-2" : ""}`}>
        {backHref && <Link href={backHref} className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-sky-900 underline">Volver a Pedidos</Link>}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            Rollo POS
            <select value={paper} aria-describedby="pos-paper-help" onChange={(event) => {
              const width = event.target.value === "58" ? 58 : 80;
              setPaper(width);
              try { localStorage.setItem(paperPreference, String(width)); } catch { /* Preferencia de esta vista. */ }
            }} className="min-h-11 rounded-xl border border-stone-300 bg-white px-2 text-base">
              <option value={58}>58 mm</option>
              <option value={80}>80 mm</option>
            </select>
          </label>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white hover:bg-slate-700">
            <Printer className="size-4" aria-hidden="true" /> Imprimir
          </button>
        </div>
        {downloadHref && (
          <div className="flex basis-full flex-wrap gap-2">
            <a className="inline-flex min-h-11 items-center rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold" href={downloadHref} download>Descargar PDF</a>
            {whatsappHref && <a className="inline-flex min-h-11 items-center rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold" href={whatsappHref} target="_blank" rel="noreferrer">Abrir WhatsApp para adjuntarlo</a>}
          </div>
        )}
        <p id="pos-paper-help" className="basis-full text-xs text-slate-600">En el cuadro de impresión, elige tu impresora POS y el mismo ancho de rollo.</p>
      </nav>
      <div className="mx-auto max-w-full" style={{ width: `${paper}mm` }}>
        <div ref={ticket} className="mx-auto max-w-full bg-white shadow-sm ring-1 ring-stone-300 print:shadow-none print:ring-0" style={{ width: paper === 58 ? "48mm" : "72mm" }}>
          {children}
        </div>
      </div>
    </>
  );
}
