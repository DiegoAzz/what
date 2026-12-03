"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, ExternalLink, MessageCircle, PauseCircle, PlayCircle, Plus, Trash2 } from "lucide-react";
import { maxSalesDemoDays, salesDemoExpiration, salesDemoPath, salesDemoProfiles, type SalesDemo, type SalesDemoProfile } from "@/lib/sales-demos";

const inputStyle = "min-h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm focus:border-emerald-400 focus:outline-none";
const buttonStyle = "inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs font-medium hover:bg-slate-800 disabled:opacity-55";

export default function AdminSalesDemos() {
  const [demos, setDemos] = useState<SalesDemo[] | null>(null);
  const [profile, setProfile] = useState<SalesDemoProfile>("fisicos");
  const [name, setName] = useState("");
  const [days, setDays] = useState("2");
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; days: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [manualCopy, setManualCopy] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/admin/demos", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudieron cargar las demos.");
        const data: { demos: SalesDemo[] } = await response.json();
        if (!controller.signal.aborted) setDemos((current) => current ?? data.demos);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("No se pudieron cargar las demos.");
      });
    return () => controller.abort();
  }, []);

  async function saveDemo(event: FormEvent<HTMLFormElement>, change?: { id: string; days: string }) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/admin/demos", {
        method: change ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change ? { id: change.id, days: Number(change.days) } : { profile, name, days: Number(days) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo guardar la demo.");
      const demo: SalesDemo = data.demo;
      setDemos((current) => [demo, ...(current ?? []).filter(({ id }) => id !== demo.id)]);
      setEditing(null);
      if (!change) setName("");
      setStatus(change ? "Vigencia actualizada." : "Demo creada. Ya puedes compartir el enlace.");
    } catch (cause) {
      setError(cause instanceof Error && cause.name === "Error" ? cause.message : "No se pudo guardar la demo.");
    } finally {
      setPending(false);
    }
  }

  async function manageDemo(demo: SalesDemo, action: "suspend" | "resume" | "delete") {
    if (pending) return;
    setPending(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/admin/demos", {
        method: action === "delete" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "delete" ? { id: demo.id } : { id: demo.id, action }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "No se pudo actualizar la demo.");
      setDemos((current) => (current ?? []).flatMap((item) => item.id !== demo.id ? [item] : data.demo ? [data.demo] : []));
      setDeleting(null);
      setEditing(null);
      setManualCopy("");
      setStatus(action === "delete" ? "Demo eliminada." : action === "suspend" ? "Demo suspendida. El enlace quedó deshabilitado."
        : data.demo.active ? "Demo reactivada. Puedes usar el mismo enlace." : "Demo reactivada. Actualiza la vigencia para recuperar el acceso.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar la demo.");
    } finally {
      setPending(false);
    }
  }

  async function copyDemo(demo: SalesDemo) {
    const url = new URL(salesDemoPath(demo.slug), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManualCopy("");
      setStatus("Enlace de la demo copiado.");
    } catch {
      setManualCopy(url);
      setStatus("Selecciona y copia el enlace de la demo.");
    }
  }

  function shareDemo(demo: SalesDemo) {
    const url = new URL(salesDemoPath(demo.slug), window.location.origin).href;
    const message = `Prueba WhatSaaS con «${demo.name}». Este enlace está disponible hasta el ${salesDemoExpiration(demo.expiresAt)} (Colombia). ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  }

  return (
    <section aria-label="Demos para compartir" className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <h2 className="text-sm font-semibold text-slate-100">Demos para compartir</h2>
      <form onSubmit={(event) => void saveDemo(event)} className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto]">
        <label className="grid gap-1 text-xs text-slate-300">
          Plantilla
          <select className={inputStyle} value={profile} onChange={(event) => setProfile(event.target.value as SalesDemoProfile)}>
            {salesDemoProfiles.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-slate-300">
          Nombre de la demo (opcional)
          <input className={inputStyle} value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Ej. Barbería Central" />
        </label>
        <label className="grid gap-1 text-xs text-slate-300">
          Duración en días
          <input className={inputStyle} type="number" required min={1} max={maxSalesDemoDays} value={days} onChange={(event) => setDays(event.target.value)} />
        </label>
        <button type="submit" disabled={pending || !demos} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50">
          <Plus aria-hidden="true" className="size-4" /> Crear enlace
        </button>
      </form>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {status && <p role="status" className="text-sm text-emerald-200">{status}</p>}
      {manualCopy && <input aria-label="Enlace de la demo para copiar" className={inputStyle} readOnly value={manualCopy} onFocus={(event) => event.currentTarget.select()} />}
      {demos?.length === 0 && <p className="text-sm text-slate-400">Aún no has creado demos.</p>}
      {!demos && !error && <p className="text-sm text-slate-400">Cargando demos…</p>}
      {Boolean(demos?.length) && (
        <ul className="max-h-[32rem] divide-y divide-slate-800 overflow-y-auto border-t border-slate-800">
          {demos?.map((demo) => (
            <li key={demo.id} className="grid gap-2 py-3 lg:grid-cols-[minmax(10rem,1fr)_minmax(0,auto)] lg:items-center">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-semibold">{demo.name}</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {salesDemoProfiles.find(({ id }) => id === demo.profile)?.label} · {demo.suspended ? "Suspendida · Vigencia hasta" : demo.active ? "Vence" : "Venció"} {salesDemoExpiration(demo.expiresAt)} (Colombia)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                {demo.active && <>
                  <a href={salesDemoPath(demo.slug)} target="_blank" rel="noreferrer" className={buttonStyle}>
                    <ExternalLink className="size-3.5" /> Abrir demo
                  </a>
                  <button type="button" className={buttonStyle} onClick={() => void copyDemo(demo)}>
                    <Copy className="size-3.5" /> Copiar enlace
                  </button>
                  <button type="button" className={buttonStyle} onClick={() => shareDemo(demo)}>
                    <MessageCircle className="size-3.5" /> Compartir por WhatsApp
                  </button>
                </>}
                <button type="button" className={buttonStyle} disabled={pending} onClick={() => {
                  setDeleting(null);
                  setEditing({ id: demo.id, days: "2" });
                }}>Cambiar vigencia</button>
                <button type="button" className={buttonStyle} disabled={pending} onClick={() => void manageDemo(demo, demo.suspended ? "resume" : "suspend")}>
                  {demo.suspended ? <PlayCircle className="size-4" aria-hidden="true" /> : <PauseCircle className="size-4" aria-hidden="true" />}
                  {demo.suspended ? "Reactivar" : "Suspender"}
                </button>
                <button type="button" className={`${buttonStyle} text-rose-300`} disabled={pending} aria-expanded={deleting === demo.id} onClick={() => {
                  setEditing(null);
                  setDeleting(demo.id);
                }}>
                  <Trash2 className="size-4" aria-hidden="true" /> Eliminar
                </button>
              </div>
              {editing?.id === demo.id && (
                <form onSubmit={(event) => void saveDemo(event, editing)} className="flex flex-wrap items-end gap-2 rounded-lg bg-slate-950 p-2 lg:col-span-2">
                  <label className="grid gap-1 text-xs text-slate-300">
                    Días desde hoy
                    <input type="number" required min={1} max={maxSalesDemoDays} value={editing.days}
                      className={inputStyle} onChange={(event) => setEditing({ id: demo.id, days: event.target.value })} />
                  </label>
                  <button type="submit" disabled={pending} className={buttonStyle}>Guardar vigencia</button>
                  <button type="button" disabled={pending} className={buttonStyle} onClick={() => setEditing(null)}>Cancelar</button>
                </form>
              )}
              {deleting === demo.id && (
                <div role="group" aria-label="Confirmar eliminación" className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 lg:col-span-2">
                  <p className="min-w-48 flex-1 text-xs text-rose-100">Se eliminarán de forma permanente «{demo.name}» y sus datos de prueba.</p>
                  <button type="button" disabled={pending} className={buttonStyle} onClick={() => setDeleting(null)}>Cancelar</button>
                  <button type="button" disabled={pending} onClick={() => void manageDemo(demo, "delete")}
                    className="min-h-10 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-55">
                    Eliminar definitivamente
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
