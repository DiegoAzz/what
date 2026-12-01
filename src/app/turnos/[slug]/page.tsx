"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Clock, Users } from "lucide-react";

interface QueueItem {
  turn_number: number;
  name: string;
  time: string;
  estimatedWaitMin?: number;
  status: string;
  service: string;
  duration_minutes?: number;
  source?: string;
}

export default function PublicTurnosPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug || "";
  const [data, setData] = useState<{
    businessName: string;
    todayBogota: string;
    shopStatus?: { status: string; label: string; emoji: string };
    appointmentMode?: "queue" | "slots";
    lunchRange?: string | null;
    current: QueueItem | null;
    waiting: QueueItem[];
  } | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    const load = () => {
      fetch(`/api/public/turnos/${encodeURIComponent(slug)}`)
        .then(async (r) => {
          if (r.status === 404) {
            if (!cancelled) setNotFound(true);
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((d) => {
          if (!cancelled && d) setData(d);
        });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [slug]);

  if (notFound) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6 text-sm">
        Pantalla de turnos no encontrada.
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6 text-sm">
        Cargando fila en vivo...
      </main>
    );
  }

  const st = data.shopStatus;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 flex flex-col items-center justify-center">
      <div className="max-w-3xl w-full space-y-6">
        <header className="text-center space-y-2">
          <div className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">
            Turnos en Vivo · {data.todayBogota}
          </div>
          <h1 className="text-3xl font-bold text-white">{data.businessName}</h1>
          {st && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-xs font-semibold border border-slate-700 bg-slate-900">
              <span>{st.emoji}</span>
              <span>{st.label}</span>
              {st.status === "lunch" && data.lunchRange && (
                <span className="text-amber-300">({data.lunchRange})</span>
              )}
            </div>
          )}
        </header>

        {/* Current Turn */}
        <section className="bg-emerald-500/10 border-2 border-emerald-500/50 rounded-3xl p-8 text-center space-y-2">
          <div className="text-xs uppercase tracking-widest text-emerald-300 font-semibold">
            En atención ahora
          </div>
          {data.current ? (
            <>
              <div className="text-6xl font-black text-emerald-400">#{data.current.turn_number}</div>
              <div className="text-2xl font-bold text-white">{data.current.name}</div>
              <div className="text-sm text-slate-300">
                {data.current.service}
                {data.current.duration_minutes ? ` (${data.current.duration_minutes} min)` : ""} ·{" "}
                {data.current.time}
              </div>
            </>
          ) : (
            <div className="text-xl font-semibold text-slate-400 py-4">
              {st?.status === "lunch"
                ? "🍽️ Barbero en almuerzo — retomamos pronto"
                : st?.status === "closed"
                ? "🔴 Local cerrado por hoy"
                : "Sin turno en atención en este momento"}
            </div>
          )}
        </section>

        {/* Waiting Queue */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between text-sm font-semibold">
            <span className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-400" />
              Próximos turnos en fila ({data.waiting.length})
            </span>
            <span className="text-xs text-slate-400 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Actualiza cada 5s
            </span>
          </div>

          {data.waiting.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">
              No hay turnos en espera hoy.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {data.waiting.map((w) => (
                <div
                  key={w.turn_number}
                  className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-slate-800 text-emerald-400 font-bold flex items-center justify-center text-sm shrink-0">
                      #{w.turn_number}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{w.name}</div>
                      <div className="text-xs text-slate-400 truncate">
                        {w.service}
                        {w.duration_minutes ? ` · ${w.duration_minutes}m` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono text-emerald-300">
                      {w.estimatedWaitMin !== undefined ? `~${w.estimatedWaitMin} min` : w.time}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {w.source === "walkin" ? "En local" : "WhatsApp"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
