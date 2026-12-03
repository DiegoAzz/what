"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { reservationDate, reservationEvents, reservationStatuses, type PublicTableReservation } from "@/lib/table-reservations";

export default function TableReservationForm({ slug, name }: { slug: string; name: string }) {
  const storeHref = `/tienda/${encodeURIComponent(slug)}`;
  const api = `/api${storeHref}/reservas`;
  const requestId = useRef("");
  const [reservation, setReservation] = useState<PublicTableReservation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh(id: string, signal?: AbortSignal) {
    try {
      const response = await fetch(`${api}?${new URLSearchParams({ solicitud: id })}`, { signal, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo consultar la reserva.");
      if (!signal?.aborted) {
        setReservation(data.reservation);
        setError("");
      }
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "No se pudo consultar la reserva.");
    }
  }

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("solicitud");
    if (!id) return;
    const controller = new AbortController();
    const url = `${api}?${new URLSearchParams({ solicitud: id })}`;
    void fetch(url, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!controller.signal.aborted) {
        if (response.ok) setReservation(data.reservation);
        else setError(data.error || "No se pudo consultar la reserva.");
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError("No se pudo conectar con la tienda.");
    });
    return () => controller.abort();
  }, [api]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      requestId.current ||= crypto.randomUUID();
      const fields = Object.fromEntries(new FormData(event.currentTarget));
      const response = await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, id: requestId.current, partySize: Number(fields.partySize) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No se pudo enviar la solicitud.");
      setReservation(data.reservation);
      window.history.replaceState(null, "", `${storeHref}/reservar?${new URLSearchParams({ solicitud: data.reservation.id })}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo enviar la solicitud.");
    } finally {
      setBusy(false);
    }
  }

  const inputStyle = "min-h-11 min-w-0 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base";
  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-6 text-slate-900 sm:py-10">
      <section className="mx-auto max-w-xl space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6">
        <Link href={storeHref} className="text-sm font-semibold text-sky-900 underline">Volver a {name}</Link>
        <h1 className="text-2xl font-bold">{reservation ? "Tu solicitud de reserva" : "Reserva una mesa"}</h1>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {reservation ? (
          <div className="space-y-3">
            <p role="status" className="rounded-lg bg-amber-50 p-3 font-semibold">{reservationStatuses[reservation.status]}</p>
            <p>{reservationEvents[reservation.event_type]} · {reservation.party_size} {reservation.party_size === 1 ? "persona" : "personas"}</p>
            <p>{reservationDate.format(new Date(reservation.starts_at))}</p>
            {reservation.status === "pending" && <p className="text-sm text-slate-600">El negocio recibió tu solicitud. Consulta aquí cuando quieras revisar si ya fue confirmada.</p>}
            <button type="button" onClick={() => void refresh(reservation.id)} className="min-h-11 rounded-lg border border-stone-300 px-3 text-sm font-semibold">Actualizar estado</button>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-3">
            <p className="text-sm text-slate-600">Envía tu solicitud para que el negocio pueda confirmar la disponibilidad. Horario de Colombia.</p>
            <label className="grid gap-1 text-sm font-medium">Nombre
              <input name="name" autoComplete="name" required maxLength={120} className={inputStyle} />
            </label>
            <label className="grid gap-1 text-sm font-medium">Celular de contacto
              <input name="phone" type="tel" autoComplete="tel" required maxLength={24} className={inputStyle} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm font-medium">Fecha
                <input name="date" type="date" required className={inputStyle} />
              </label>
              <label className="grid gap-1 text-sm font-medium">Hora
                <input name="time" type="time" required className={inputStyle} />
              </label>
              <label className="grid gap-1 text-sm font-medium">Personas
                <input name="partySize" type="number" required min={1} max={200} defaultValue={2} className={inputStyle} />
              </label>
              <label className="grid gap-1 text-sm font-medium">Motivo
                <select name="event" className={inputStyle}>{Object.entries(reservationEvents).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
              </label>
            </div>
            <label className="grid gap-1 text-sm font-medium">Detalles del evento (opcional)
              <textarea name="notes" rows={3} maxLength={500} className={inputStyle} />
            </label>
            <button type="submit" disabled={busy} className="min-h-11 justify-self-start rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Enviando…" : "Solicitar reserva"}</button>
          </form>
        )}
      </section>
    </main>
  );
}
