"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Download, ExternalLink, QrCode, X } from "lucide-react";
import QRCode from "qrcode";
import RestaurantStaff from "@/components/RestaurantStaff";

type Table = { id: string; name: string; active: boolean };

export default function RestaurantTables({ businessId }: { businessId?: string }) {
  const [tables, setTables] = useState<Table[]>([]);
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<{ table: Table; image: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [faq, setFaq] = useState("");
  const [faqSaving, setFaqSaving] = useState(false);
  const [faqStatus, setFaqStatus] = useState("");
  const [faqLoaded, setFaqLoaded] = useState(false);
  const api = "/api/client/mesas";

  useEffect(() => {
    const signal = new AbortController();
    const suffix = businessId ? `?businessId=${encodeURIComponent(businessId)}` : "";
    fetch(api + suffix, { signal: signal.signal }).then(async (response) => {
      if (!response.ok) throw new Error("No se pudieron cargar las mesas.");
      const data = await response.json();
      setTables(data.tables);
      setFaq(data.faq);
      setFaqLoaded(true);
    }).catch(() => {
      if (!signal.signal.aborted) setError("No se pudieron cargar las mesas.");
    }).finally(() => {
      if (!signal.signal.aborted) setLoading(false);
    });
    return () => signal.abort();
  }, [businessId]);

  async function save(method: "POST" | "PATCH", details: { name: string } | { id: string; active: boolean }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(api, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, ...details }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo guardar la mesa.");
      const table: Table = data.table;
      setTables((current) => [...current.filter(({ id }) => id !== table.id), table]
        .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true })));
      if (method === "POST") setName("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar la mesa.");
    } finally {
      setBusy(false);
    }
  }

  async function showCode(table: Table) {
    setError("");
    const url = new URL(`/mesa/${table.id}`, window.location.origin).href;
    try {
      const image = await QRCode.toDataURL(url, { width: 420, margin: 4, errorCorrectionLevel: "M" });
      setPreview({ table, image, url });
    } catch {
      setError("No se pudo generar el código QR.");
    }
  }

  function addTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() && !busy) void save("POST", { name: name.trim() });
  }

  async function saveFaq(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!faqLoaded || faqSaving) return;
    setFaqSaving(true);
    setFaqStatus("");
    try {
      const response = await fetch(api, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, faq }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudieron guardar las preguntas frecuentes.");
      setFaq(data.faq);
      setFaqStatus("Preguntas frecuentes guardadas.");
    } catch (cause) {
      setFaqStatus(cause instanceof Error ? cause.message : "No se pudieron guardar las preguntas frecuentes.");
    } finally {
      setFaqSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div>
        <h2 className="font-semibold">Mesas y códigos QR</h2>
        <p className="mt-1 text-sm text-slate-400">Crea una mesa, descarga su QR y ponlo donde los clientes puedan escanearlo. El menú usa los productos activos con existencias.</p>
      </div>
      <form onSubmit={addTable} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          Nombre de la mesa
          <input required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} placeholder="Mesa 1" className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" />
        </label>
        <button disabled={busy || !name.trim()} className="rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-45">Crear mesa</button>
      </form>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {loading && <p role="status" className="text-sm text-slate-400">Cargando mesas…</p>}
      <ul className="divide-y divide-slate-800">
        {tables.map((table) => (
          <li key={table.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="font-medium">{table.name}</p><p className="text-xs text-slate-400">{table.active ? "Activa" : "Pausada"}</p></div>
            <div className="flex flex-wrap gap-2 text-sm">
              <button type="button" onClick={() => void showCode(table)} className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2"><QrCode className="size-4" /> Ver QR</button>
              <button type="button" disabled={busy} onClick={() => void save("PATCH", { id: table.id, active: !table.active })} className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-50">{table.active ? "Pausar" : "Activar"}</button>
            </div>
          </li>
        ))}
      </ul>
      {preview && (
        <div className="max-w-sm rounded-xl border border-slate-700 bg-slate-950 p-4 text-center">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">{preview.table.name}</h3>
            <button type="button" onClick={() => setPreview(null)} aria-label="Cerrar código QR" className="rounded-lg p-2 hover:bg-slate-800"><X className="size-4" /></button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview.image} alt={`Código QR de ${preview.table.name}`} className="mx-auto my-3 aspect-square w-56 rounded-lg bg-white" />
          <div className="flex flex-wrap justify-center gap-3 text-sm text-sky-300">
            <a href={preview.image} download={`${preview.table.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-qr.png`} className="flex items-center gap-1"><Download className="size-4" /> Descargar PNG</a>
            <Link href={preview.url} target="_blank" rel="noreferrer" className="flex items-center gap-1"><ExternalLink className="size-4" /> Abrir menú</Link>
          </div>
        </div>
      )}
      {faqLoaded && (
        <form onSubmit={saveFaq} className="space-y-3 border-t border-slate-800 pt-4">
          <label className="grid gap-2 text-sm font-medium">
            Preguntas frecuentes del chat de mesa
            <span className="font-normal text-slate-400">Los clientes podrán consultar estas respuestas desde el QR. Las demás preguntas llegan a Inbox en Vivo.</span>
            <textarea value={faq} onChange={(event) => { setFaq(event.target.value); setFaqStatus(""); }} readOnly={faqSaving} rows={4} maxLength={3000} placeholder="Escribe una pregunta y su respuesta. Puedes agregar varias." className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button disabled={faqSaving} className="min-h-11 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-slate-950 disabled:opacity-45">Guardar preguntas frecuentes</button>
            {faqStatus && <p role="status" className="text-sm text-slate-300">{faqStatus}</p>}
          </div>
        </form>
      )}
      <RestaurantStaff businessId={businessId} />
    </section>
  );
}
