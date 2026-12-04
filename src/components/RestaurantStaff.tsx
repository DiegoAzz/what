"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Copy, UserRoundPlus } from "lucide-react";
import { staffModules, type StaffModule } from "@/lib/staff-modules";

type StaffMember = { id: string; name: string; email: string; active: boolean; module: StaffModule };
const field = "min-h-11 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 text-base";

export default function RestaurantStaff({ businessId }: { businessId?: string }) {
  const [members, setMembers] = useState<StaffMember[] | null>(null);
  const [drivers, setDrivers] = useState<{ id: string; name: string }[]>([]);
  const [module, setModule] = useState<StaffModule>("waiter");
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const suffix = businessId ? `?businessId=${encodeURIComponent(businessId)}` : "";
  const endpoint = `/api/client/meseros${suffix}`;

  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint, { signal: abort.signal, cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo cargar el equipo.");
      setMembers(data.staff);
      setDrivers(data.drivers);
    }).catch((error) => {
      if (!abort.signal.aborted) setFeedback({ text: error instanceof Error ? error.message : "No se pudo cargar el equipo.", error: true });
    });
    return () => abort.abort();
  }, [endpoint]);

  async function save(method: "POST" | "PATCH", body: Record<string, unknown>) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(endpoint, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo guardar el acceso.");
      if (method === "POST") {
        setMembers((current) => [...(current ?? []), data.staff].sort((a, b) => a.name.localeCompare(b.name, "es")));
        if (body.module === "driver") setDrivers((current) => current.filter((driver) => driver.id !== body.driverId));
        setShowForm(false);
        setFeedback({ text: `Acceso creado para ${data.staff.name}.` });
      } else {
        const active = body.active === true;
        setMembers((current) => current?.map((member) => member.id === body.id ? { ...member, active } : member) ?? null);
        setFeedback({ text: active ? "Acceso activado." : "Acceso pausado." });
      }
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "No se pudo guardar el acceso.", error: true });
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) void save("POST", Object.fromEntries(new FormData(event.currentTarget)));
  }

  async function copyModule(module: StaffModule) {
    const url = new URL(staffModules[module].href, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ text: "Enlace del módulo copiado." });
    } catch {
      setFeedback({ text: url });
    }
  }

  return (
    <section aria-labelledby="restaurant-staff" className="space-y-3 border-t border-slate-800 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="restaurant-staff" className="font-semibold">Equipo y accesos</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {!showForm && members && <button type="button" onClick={() => { setShowForm(true); setModule("waiter"); setFeedback(null); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-400 px-3 text-sm font-bold text-slate-950"><UserRoundPlus className="size-4" /> Crear acceso</button>}
        </div>
      </div>
      {showForm && <form onSubmit={create} className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/60 p-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-1 text-sm">
            <label htmlFor="restaurant-staff-module">Módulo</label>
            <select id="restaurant-staff-module" name="module" className={field} value={module} onChange={(event) => setModule(event.target.value as StaffModule)}>
              {Object.entries(staffModules).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {module === "driver" && <div className="grid gap-1 text-sm">
            <label htmlFor="restaurant-staff-driver">Domiciliario registrado</label>
            <select id="restaurant-staff-driver" name="driverId" className={field} defaultValue="" required>
              <option value="" disabled>Elige un domiciliario</option>
              {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
            </select>
          </div>}
        </div>
        {module === "driver" && drivers.length === 0 && <p className="text-sm text-slate-400">Agrega un domiciliario desde Pedidos → Domiciliarios para vincular su cuenta.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">Nombre<input className={field} required name="name" maxLength={80} autoComplete="off" /></label>
          <label className="grid gap-1 text-sm">Correo del personal<input className={field} required type="email" name="email" maxLength={254} autoComplete="off" /></label>
          <label className="grid gap-1 text-sm">Contraseña inicial<input className={field} required type="password" name="password" minLength={8} maxLength={72} autoComplete="new-password" /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className="min-h-10 rounded-lg bg-emerald-400 px-3 text-sm font-bold text-slate-950 disabled:opacity-50">{busy ? "Guardando…" : "Guardar acceso"}</button>
          <button type="button" disabled={busy} onClick={() => { setShowForm(false); setFeedback(null); }} className="min-h-10 rounded-lg border border-slate-700 px-3 text-sm font-semibold">Cancelar</button>
        </div>
      </form>}
      {feedback && <p role={feedback.error ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm ${feedback.error ? "bg-rose-950/60 text-rose-200" : "bg-emerald-950/70 text-emerald-200"}`}>{feedback.text}</p>}
      {members?.length === 0 && !showForm && <p className="text-sm text-slate-400">Aún no hay accesos para el personal.</p>}
      {members && members.length > 0 && <ul className="divide-y divide-slate-800">
        {members.map((member) => <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{member.name} <span className={`text-xs ${member.active ? "text-emerald-300" : "text-slate-400"}`}>· {staffModules[member.module].label} · {member.active ? "Activo" : "Pausado"}</span></p>
            <p className="text-xs text-slate-400 [overflow-wrap:anywhere]">{member.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyModule(member.module)} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm font-semibold"><Copy className="size-4" /> Copiar enlace</button>
            <button type="button" disabled={busy} onClick={() => void save("PATCH", { id: member.id, active: !member.active })} className="min-h-10 rounded-lg border border-slate-700 px-3 text-sm font-semibold disabled:opacity-50">{member.active ? "Pausar acceso" : "Activar acceso"}</button>
          </div>
        </li>)}
      </ul>}
    </section>
  );
}
