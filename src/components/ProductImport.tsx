"use client";

import { useId, useState } from "react";
import { Download } from "lucide-react";
import type { SheetData } from "read-excel-file/universal";
import { formatMoney } from "@/lib/currency";
import { maxProductImportBytes, maxProductImportRows, type ProductImportReport } from "@/lib/product-import";

export default function ProductImport({ businessId, currency, onImported }: {
  businessId: string;
  currency: string;
  onImported: () => void;
}) {
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<SheetData | null>(null);
  const [report, setReport] = useState<ProductImportReport | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [updateAvailability, setUpdateAvailability] = useState(false);

  async function submit(preview: boolean) {
    if (!file || busy) return;
    setBusy(true);
    setError("");

    try {
      let data = rows;
      if (preview) {
        if (!/\.xlsx$/i.test(file.name) || file.size > maxProductImportBytes) {
          throw new Error("Selecciona un archivo .xlsx de hasta 1 MB.");
        }
        try {
          const { readSheet } = await import("read-excel-file/universal");
          try {
            data = await readSheet(file, "Carga");
          } catch (cause) {
            if (!(cause instanceof Error) || !cause.message.startsWith('Sheet "Carga" not found.')) throw cause;
            data = await readSheet(file);
          }
        } catch {
          throw new Error("No se pudo abrir el archivo Excel. Guárdalo como .xlsx y vuelve a intentarlo.");
        }
      }
      if (!data) return;

      const response = await fetch(`/api/client/products/import?businessId=${encodeURIComponent(businessId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preview, rows: data, updateAvailability }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error ?? result?.errors?.[0] ?? "No se pudo procesar el catálogo.");

      setRows(data);
      setReport(result);
      setFinished(!preview);
      if (!preview) onImported();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo procesar el catálogo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Importar productos físicos" className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-100">Importar productos físicos</h3>
          <p className="text-slate-300">Llena la hoja <strong>Carga</strong> y revisa el archivo antes de importar.</p>
        </div>
        <a href="/plantillas/productos.xlsx" download="Plantilla-productos.xlsx"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 font-semibold text-emerald-200 hover:bg-emerald-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300">
          <Download aria-hidden="true" className="size-4" /> Descargar plantilla de Excel
        </a>
      </div>
      <div className="space-y-1">
        <p className="text-slate-300">Sube un Excel con <strong>Nombre</strong> y <strong>Precio</strong>. Puedes incluir <strong>Stock</strong>, <strong>Categoría</strong>, <strong>Descripción corta</strong> y <strong>Descripción completa</strong>.</p>
        <p className="text-slate-400">Hasta {maxProductImportRows} productos por carga. Una celda de stock vacía equivale a 0. Para adicionales, usa columnas como «Adicional: Extra de queso» con su precio.</p>
        <p className="text-slate-400">Usa la columna «Disponibilidad» con «Por preparación» o «Con inventario».</p>
      </div>
      <label className="flex items-center gap-2 text-slate-300">
        <input type="checkbox" checked={updateAvailability} disabled={busy} onChange={event => {
          setUpdateAvailability(event.target.checked);
          setReport(null);
          setFinished(false);
        }} />
        Actualizar el modo de disponibilidad de productos existentes
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 space-y-1">
          <label htmlFor={fileId} className="block font-medium text-slate-200">Archivo Excel (.xlsx)</label>
          <input id={fileId} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy}
            onChange={(event) => {
              setFile(event.currentTarget.files?.[0] ?? null);
              setRows(null);
              setReport(null);
              setError("");
              setFinished(false);
            }}
            className="block max-w-full rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-200 file:mr-2 file:rounded-md file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-slate-100"
          />
        </div>
        <button type="button" disabled={!file || busy || finished} onClick={() => void submit(true)}
          className="rounded-lg border border-slate-600 px-3 py-2 text-slate-200 hover:bg-slate-800 disabled:opacity-50">Revisar archivo</button>
      </div>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {busy && <p role="status" className="text-slate-300">Procesando el catálogo…</p>}
      {report && (
        <div className="space-y-2 border-t border-slate-700 pt-3">
          <p role="status" className="font-semibold text-slate-100">
            {finished ? `${report.added} variantes agregadas` : `${report.ready} variantes listas para importar`}
            {(finished ? report.updated : report.updates) > 0 && (finished
              ? ` · ${report.updated} modos de disponibilidad actualizados`
              : ` · ${report.updates} modos de disponibilidad por actualizar`)}
            {` · ${report.duplicates} duplicadas · ${report.pending} por confirmar`}
          </p>
          {report.errors.length > 0 && (
            <div role="alert" className="space-y-1 text-red-300">
              <p>Corrige {report.errors.length} filas para importar el catálogo.</p>
              <ul className="list-inside list-disc">{report.errors.slice(0, 8).map(message => <li key={message}>{message}</li>)}</ul>
            </div>
          )}
          {!finished && report.examples.length > 0 && (
            <ul aria-label="Vista previa de productos" className="divide-y divide-slate-800 text-slate-300">
              {report.examples.map(product => (
                <li key={product.name} className="flex flex-wrap justify-between gap-1 py-1.5">
                  <span>{product.name}</span><span>{formatMoney(product.price, currency)} · {product.trackStock === false ? "Por preparación" : `Stock ${product.stock}`}</span>
                </li>
              ))}
            </ul>
          )}
          {!finished && (report.ready > 0 || report.updates > 0) && report.errors.length === 0 && (
            <button type="button" disabled={busy} onClick={() => void submit(false)}
              className="rounded-lg bg-emerald-500 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50">{report.updates > 0 ? "Aplicar cambios" : `Importar ${report.ready} variantes`}</button>
          )}
        </div>
      )}
    </section>
  );
}
