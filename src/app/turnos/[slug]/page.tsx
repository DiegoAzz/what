"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Clock, Users } from "lucide-react";

interface QueueItem {
  turn_number: number;
  name: string;
  time: string;
  status: string;
  service: string;
}

export default function PublicTurnosPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug || "";
  const [data, setData] = useState<{
    businessName: string;
    todayBogota: string;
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

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 flex flex-col items-center justify-center">
      <div className="max-w-3xl w-full space-y-6">
        <header className="text-center space-y-1">
          <div className="text-xs uppercase tracking-widest text-emerald-400 font-semibold">
            Turnos en Vivo · {data.todayBogota}
          </div>
          <h1 className="text-3xl font-bold text-white">{data.businessName}</h1>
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
                {data.current.service} · Cita {data.current.time}
              </div>
            </>
          ) : (
            <div className="text-xl font-semibold text-slate-400 py-4">
              Sin turno en atención en este momento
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
                  className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-xl bg-slate-800 text-emerald-400 font-bold flex items-center justify-center text-sm">
                      #{w.turn_number}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-white">{w.name}</div>
                      <div className="text-xs text-slate-400">{w.service}</div>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-300">{w.time}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
