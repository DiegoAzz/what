"use client";

import { useState, type FormEvent } from "react";
import { invoiceDetailFields, type InvoiceDetails } from "@/lib/invoice-details";
import InvoiceLogoSettings from "@/components/InvoiceLogoSettings";

export default function InvoiceDetailsSettings({ businessId, details, onSaved }: {
  businessId: string;
  details: InvoiceDetails;
  onSaved: (details: InvoiceDetails) => void;
}) {
  const [draft, setDraft] = useState(details);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatus("");
    setError("");
    try {
      const response = await fetch("/api/client/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, invoice_details: draft }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error || "No se pudieron guardar los datos fiscales.");
        return;
      }
      onSaved(draft);
      setStatus("Datos fiscales guardados.");
    } catch {
      setError("No se pudieron guardar los datos fiscales.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs sm:p-5">
      <InvoiceLogoSettings businessId={businessId} />
      <fieldset disabled={saving}>
        <legend className="text-sm font-semibold">Datos fiscales y de contacto</legend>
        <p className="mt-1 text-slate-400">Aparecen en el encabezado del comprobante POS. Si dejas la dirección fiscal vacía, se usará la dirección del local.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {invoiceDetailFields.map(({ key, label, maxLength, type }) => (
            <label key={key} className="grid min-w-0 gap-1 text-slate-300">
              {label}
              <input
                type={type}
                value={draft[key] || ""}
                onChange={(event) => { setDraft({ ...draft, [key]: event.target.value }); setStatus(""); setError(""); }}
                maxLength={maxLength}
                className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base text-slate-100"
              />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={saving} className="min-h-11 rounded-lg bg-emerald-500 px-4 font-semibold text-slate-950 disabled:opacity-50">Guardar datos fiscales</button>
        {status && <p role="status" className="text-emerald-300">{status}</p>}
        {error && <p role="alert" className="text-rose-300">{error}</p>}
      </div>
    </form>
  );
}
