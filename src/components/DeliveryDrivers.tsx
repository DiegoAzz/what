"use client";

import { useEffect, useState, type FormEvent } from "react";
import { driverPhone, type DeliveryDriver } from "@/lib/delivery-drivers";

const emptyContact = { name: "", phone: "" };

export default function DeliveryDrivers({ businessId, drivers, onChange }: {
  businessId: string;
  drivers: DeliveryDriver[];
  onChange: (drivers: DeliveryDriver[]) => void;
}) {
  const [draft, setDraft] = useState(emptyContact);
  const [editing, setEditing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = `/api/client/drivers?businessId=${encodeURIComponent(businessId)}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(api, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) onChange(data.drivers);
    }).catch(() => {
      if (!controller.signal.aborted) setError("No se pudieron cargar los domiciliarios.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [api, onChange]);

  function cancelEdit() {
    setEditing(null);
    setDraft(emptyContact);
  }

  async function save(change: { id?: string; active?: boolean; name?: string; phone?: string }) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(api, {
        method: change.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "No se pudo guardar el domiciliario.");
        return false;
      }
      const driver: DeliveryDriver = data.driver;
      onChange([...drivers.filter(({ id }) => id !== driver.id), driver].sort((a, b) =>
        Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "es")
      ));
      return true;
    } catch {
      setError("No se pudo guardar el domiciliario.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || loading) return;
    if (!driverPhone(draft.phone)) {
      setError("Escribe un teléfono válido para el domiciliario.");
      return;
    }
    if (await save({ ...draft, id: editing ?? undefined })) cancelEdit();
  }

  return (
    <details className="rounded-2xl border border-slate-800 bg-slate-900 p-3 text-sm">
      <summary className="min-h-10 cursor-pointer pt-2 font-semibold">Domiciliarios ({drivers.filter(({ active }) => active).length} activos)</summary>
      <div className="space-y-3 border-t border-slate-800 pt-3">
        <form onSubmit={saveContact} className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 gap-1 text-xs">Nombre
            <input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} readOnly={busy} maxLength={80} className="min-h-11 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base" />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">Teléfono
            <input required type="tel" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} readOnly={busy} maxLength={32} className="min-h-11 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base" />
          </label>
          <button disabled={busy || loading} className="min-h-11 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-slate-950 disabled:opacity-50">
            {editing ? "Guardar domiciliario" : "Registrar domiciliario"}
          </button>
          {editing && <button type="button" disabled={busy} onClick={cancelEdit} className="min-h-11 rounded-lg border border-slate-700 px-3 text-xs">Cancelar edición</button>}
        </form>
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        {loading && <p role="status" className="text-xs text-slate-400">Cargando domiciliarios…</p>}
        <ul className="divide-y divide-slate-800">
          {drivers.map((driver) => (
            <li key={driver.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-semibold">{driver.name}</p>
                <p className="text-xs text-slate-400">{driver.phone} · {driver.active ? "Activo" : "Inactivo"}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => {
                  setError("");
                  setEditing(driver.id);
                  setDraft({ name: driver.name, phone: driver.phone });
                }} className="min-h-10 rounded-lg border border-slate-700 px-2.5 text-xs">Editar</button>
                <button type="button" disabled={busy} onClick={() => void save({ id: driver.id, active: !driver.active })} className="min-h-10 rounded-lg border border-slate-700 px-2.5 text-xs">
                  {driver.active ? "Desactivar" : "Activar"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

export function DeliveryDispatch({ drivers, currentDriver, enRoute, onDispatch }: {
  drivers: DeliveryDriver[];
  currentDriver?: string | null;
  enRoute: boolean;
  onDispatch: (driverId?: string) => Promise<boolean>;
}) {
  const [selection, setSelection] = useState("");
  const [sending, setSending] = useState(false);
  const choices = drivers.filter(({ id }) => id !== currentDriver);
  const driverId = choices.find(({ id }) => id === selection)?.id;

  if (enRoute && !choices.length) return null;

  return (
    <div className="inline-flex items-center gap-1.5">
      {choices.length > 0 && (
        <select aria-label="Domiciliario del pedido" disabled={sending} value={driverId ?? ""} onChange={(event) => setSelection(event.target.value)} className="min-h-10 max-w-40 rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs">
          <option value="">{enRoute ? "Elegir otro" : "Sin asignar"}</option>
          {choices.map(({ id, name, phone }) => <option key={id} value={id}>{name} · {phone}</option>)}
        </select>
      )}
      <button type="button" disabled={sending || (enRoute && !driverId)} onClick={async () => {
        setSending(true);
        try {
          if (await onDispatch(driverId)) setSelection("");
        } finally {
          setSending(false);
        }
      }} className="min-h-10 rounded-lg border border-sky-500/40 bg-sky-500/20 px-2.5 font-semibold text-sky-300 hover:bg-sky-500/30 disabled:opacity-50">
        {enRoute ? "Cambiar domiciliario" : "Despachar"}
      </button>
    </div>
  );
}
