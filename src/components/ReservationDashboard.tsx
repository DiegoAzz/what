"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { reservationDate, reservationEvents, reservationStatuses, type ReservationStatus, type TableReservation } from "@/lib/table-reservations";

type Schedule = { reservations: TableReservation[]; tables: { id: string; name: string }[]; hasMore: boolean };

export default function ReservationDashboard({ businessId, slug }: { businessId: string; slug: string }) {
  const [data, setData] = useState<Schedule | null>(null);
  const [status, setStatus] = useState<ReservationStatus | "">("pending");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const api = "/api/client/reservas";

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ businessId, status, page: String(page) });
    const load = async () => {
      try {
        const response = await fetch(`${api}?${params}`, { signal: controller.signal, cache: "no-store" });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) setData(result);
        else setError(result.error || "No se pudieron cargar las reservas.");
      } catch {
        if (!controller.signal.aborted) setError("No se pudieron cargar las reservas.");
      }
    };
    void load();
    return () => controller.abort();
  }, [businessId, status, page, revision]);

  async function update(id: string, status: Exclude<ReservationStatus, "pending">, details?: { tableIds: string[]; duration: number }) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(api, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, id, status, ...details }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) setRevision((value) => value + 1);
        throw new Error(result.error || "No se pudo actualizar la reserva.");
      }
      setNotice(`Reserva ${reservationStatuses[status].toLowerCase()}.`);
      setAssigning(null);
      setRevision((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar la reserva.");
    } finally {
      setBusy(false);
    }
  }

  function confirm(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const tableIds = form.getAll("table").map(String);
    if (!tableIds.length) {
      setError("Selecciona al menos una mesa.");
      return;
    }
    void update(id, "confirmed", { tableIds, duration: Number(form.get("duration")) });
  }

  const reservationLink = `/tienda/${encodeURIComponent(slug)}/reservar`;
  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-3 sm:p-5" aria-label="Reservas de mesa">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Reservas de mesa</h2>
        {!!data?.tables.length && <Link href={reservationLink} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-emerald-300">Abrir formulario público</Link>}
      </header>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Estado
          <select value={status} onChange={(event) => {
            setStatus(event.target.value as typeof status);
            setPage(1);
            setData(null);
            setAssigning(null);
            setError("");
          }} className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-3">
            <option value="">Todas</option>
            {Object.entries(reservationStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => { setError(""); setRevision((value) => value + 1); }} className="min-h-10 rounded-lg border border-slate-700 px-3 text-sm">Actualizar</button>
      </div>
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-950 p-2 text-sm text-rose-200">{error}</p>}
      {!data && !error && <p role="status" className="text-sm text-slate-400">Cargando reservas…</p>}
      {data && !data.reservations.length && <p className="text-sm text-slate-400">No hay reservas para este filtro.</p>}
      {data && !data.tables.length && <p className="text-sm text-amber-300">Crea o activa una mesa en Mesas y QR para aceptar reservas.</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {data?.reservations.map((reservation) => (
          <li key={reservation.id} className="min-w-0 space-y-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">{reservationEvents[reservation.event_type]} · {reservation.party_size} pers.</h3>
              <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs font-medium text-emerald-200">{reservationStatuses[reservation.status]}</span>
            </div>
            <p className="text-slate-300">{reservationDate.format(new Date(reservation.starts_at))}{reservation.ends_at ? ` – ${reservationDate.format(new Date(reservation.ends_at))}` : ""}</p>
            <p>{reservation.contact_name} · <a href={`tel:+${reservation.contact_phone.length === 10 ? "57" : ""}${reservation.contact_phone}`} className="font-medium text-sky-300 underline">{reservation.contact_phone}</a></p>
            {reservation.notes && <p className="whitespace-pre-wrap text-slate-300">{reservation.notes}</p>}
            {reservation.tables.length > 0 && <p className="font-semibold text-emerald-300">{reservation.tables.map(({ name }) => name).join(", ")}</p>}
            {reservation.status === "pending" && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={busy || !data.tables.length} onClick={() => { setAssigning(reservation.id); setError(""); }} className="min-h-10 rounded-lg bg-emerald-400 px-3 font-semibold text-slate-950 disabled:opacity-45">Asignar mesas</button>
                <button type="button" disabled={busy} onClick={() => void update(reservation.id, "declined")} className="min-h-10 rounded-lg border border-slate-700 px-3 text-rose-300">Rechazar</button>
              </div>
            )}
            {reservation.status === "confirmed" && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => void update(reservation.id, "completed")} className="min-h-10 rounded-lg border border-emerald-700 px-3 text-emerald-300">Marcar atendida</button>
                <button type="button" disabled={busy} onClick={() => void update(reservation.id, "cancelled")} className="min-h-10 rounded-lg border border-slate-700 px-3 text-rose-300">Cancelar reserva</button>
              </div>
            )}
            {assigning === reservation.id && reservation.status === "pending" && (
              <form onSubmit={(event) => confirm(event, reservation.id)} className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                <fieldset disabled={busy} className="flex flex-wrap gap-2">
                  <legend className="mb-1 font-semibold">Mesas</legend>
                  {data.tables.map((table) => (
                    <label key={table.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-700 px-2">
                      <input name="table" type="checkbox" value={table.id} className="accent-emerald-400" />{table.name}
                    </label>
                  ))}
                </fieldset>
                <label className="flex flex-wrap items-center gap-2">
                  Duración en minutos
                  <input type="number" name="duration" min={30} max={720} defaultValue={120} required className="min-h-10 w-24 rounded-lg border border-slate-700 bg-slate-900 px-2" />
                </label>
                <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-emerald-400 px-3 font-semibold text-slate-950 disabled:opacity-45">Confirmar reserva</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {(page > 1 || data?.hasMore) && (
        <nav aria-label="Páginas de reservas" className="flex items-center justify-end gap-2 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="min-h-10 rounded-lg border border-slate-700 px-2 disabled:opacity-40">Anterior</button>
          <span>Página {page}</span>
          <button type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)} className="min-h-10 rounded-lg border border-slate-700 px-2 disabled:opacity-40">Siguiente</button>
        </nav>
      )}
    </section>
  );
}
