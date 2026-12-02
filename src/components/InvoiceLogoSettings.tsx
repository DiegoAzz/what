"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

export default function InvoiceLogoSettings({ businessId }: { businessId: string }) {
  const api = `/api/client/business/invoice-logo?businessId=${encodeURIComponent(businessId)}`;
  const [logo, setLogo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(api, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) setLogo(data.logo);
    }).catch(() => {
      if (!controller.signal.aborted) setError("No se pudo cargar el logo.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [api]);

  async function save(file?: File) {
    setError("");
    setStatus("");
    setSaving(true);
    try {
      const form = file ? new FormData() : undefined;
      if (file) form?.append("file", file);
      const response = await fetch(api, { method: file ? "PUT" : "DELETE", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo actualizar el logo.");
      setLogo(data.logo);
      setStatus(file ? "Logo guardado." : "Logo quitado.");
    } catch (cause) {
      setError(cause instanceof Error && cause.name === "Error" ? cause.message : "No se pudo actualizar el logo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset className="space-y-2 rounded-xl border border-slate-700 p-3">
      <legend className="px-1 text-sm font-semibold">Logo de la factura</legend>
      <p className="text-slate-400">Aparece en el encabezado del ticket. Usa PNG, JPG o WebP de hasta 5 MB.</p>
      <div className="flex flex-wrap items-center gap-3">
        {logo && <Image src={logo} width={88} height={56} unoptimized alt="Logo actual de la factura" className="h-14 w-[88px] rounded-lg bg-white object-contain p-1" />}
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-slate-800 px-3 font-semibold focus-within:ring-2 focus-within:ring-emerald-400 has-disabled:cursor-default has-disabled:opacity-50">
          {saving ? "Guardando…" : logo ? "Cambiar logo" : "Subir logo"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={loading || saving}
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void save(file);
            }}
          />
        </label>
        {logo && <button type="button" disabled={saving} onClick={() => void save()} className="min-h-11 rounded-lg border border-slate-700 px-3 text-slate-300 disabled:opacity-50">Quitar logo</button>}
      </div>
      {status && <p role="status" className="text-emerald-300">{status}</p>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
    </fieldset>
  );
}
