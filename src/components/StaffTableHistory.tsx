import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { query } from "@/lib/db";

const pageSize = 20;
const dateTime = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const control = "inline-flex min-h-10 items-center rounded-lg border border-slate-700 px-3 text-sm font-semibold text-slate-200 hover:bg-slate-800";

type Entry = { id: string; actorId: string; tableName: string; name: string; lastAt: Date; rounds: number; cancelledRounds: number; closed: boolean; cancelled: boolean };

export default async function StaffTableHistory({ businessId, userId, actor, page }: {
  businessId: string; userId: string | null; actor: string; page: number;
}) {
  const filteredActor = userId || actor || null;
  const [history, operators] = await Promise.all([
    query<Entry>(
      `SELECT o.id, u.id AS "actorId", t.name AS "tableName", u.name, MAX(r.created_at) AS "lastAt", COUNT(*)::int AS rounds,
              COUNT(*) FILTER (WHERE r.status = 'cancelled')::int AS "cancelledRounds",
              o.paid_at IS NOT NULL AS closed, o.status = 'cancelled' AS cancelled
       FROM table_bill_rounds r JOIN orders o ON o.id = r.order_id
       JOIN restaurant_tables t ON t.id = o.restaurant_table_id JOIN users u ON u.id = r.staff_user_id
       WHERE o.business_id = $1 AND ($2::uuid IS NULL OR r.staff_user_id = $2)
       GROUP BY o.id, t.name, u.id
       ORDER BY MAX(r.created_at) DESC, o.id, u.id LIMIT $3 OFFSET $4`,
      [businessId, filteredActor, pageSize + 1, page * pageSize],
    ),
    userId ? null : query<{ id: string; name: string }>(
      `SELECT DISTINCT u.id, u.name FROM users u JOIN table_bill_rounds r ON r.staff_user_id = u.id
       JOIN orders o ON o.id = r.order_id WHERE o.business_id = $1 ORDER BY u.name, u.id`, [businessId],
    ),
  ]);
  const href = `/mesero?businessId=${businessId}&vista=historial${actor && !userId ? `&actor=${actor}` : ""}`;
  return (
    <section aria-labelledby="staff-history" className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/65 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="staff-history" className="inline-flex items-center gap-2 text-xl font-bold"><ClipboardList className="size-5 text-emerald-300" aria-hidden="true" /> Historial de atención</h2>
        {operators && <form action="/mesero" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="businessId" value={businessId} /><input type="hidden" name="vista" value="historial" />
          <label className="grid gap-1 text-xs text-slate-300">Persona
            <select name="actor" defaultValue={actor} className="min-h-10 rounded-lg border border-slate-700 bg-slate-950 px-2 text-sm text-white">
              <option value="">Todo el equipo</option>
              {operators.rows.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button className={control}>Filtrar</button>
        </form>}
      </div>
      {history.rows.length ? <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/55">
        {history.rows.slice(0, pageSize).map((item) => {
          const name = /^\d+$/.test(item.tableName) ? `Mesa ${item.tableName}` : item.tableName;
          return <li key={`${item.id}:${item.actorId}`} className="grid gap-2 p-3 text-sm sm:grid-cols-3 sm:items-center">
            <div><p className="font-bold text-white">{name}</p><p className="text-xs text-slate-400">Comanda #{item.id.slice(0, 8).toUpperCase()}</p></div>
            <div>
              <p>{!userId && `${item.name} · `}{item.rounds} {item.rounds === 1 ? "tanda" : "tandas"}</p>
              <time dateTime={item.lastAt.toISOString()} className="text-xs text-slate-400">{dateTime.format(item.lastAt)}</time>
            </div>
            <div className="sm:text-right">
              <p className="font-semibold text-emerald-200">{item.cancelled ? "Cancelada" : item.closed ? "Cerrada" : "Abierta"}</p>
              {item.cancelledRounds > 0 && !item.cancelled && <p className="text-xs text-amber-200">{item.cancelledRounds} {item.cancelledRounds === 1 ? "tanda cancelada" : "tandas canceladas"}</p>}
            </div>
          </li>;
        })}
      </ul> : <p className="rounded-xl border border-slate-800 p-4 text-sm text-slate-300">No hay tandas registradas para esta selección.</p>}
      {(page > 0 || history.rows.length > pageSize) && <nav aria-label="Páginas del historial" className="flex flex-wrap gap-2">
        {page > 0 && <Link className={control} href={`${href}&pagina=${page}`}>Anterior</Link>}
        {history.rows.length > pageSize && <Link className={control} href={`${href}&pagina=${page + 2}`}>Siguiente</Link>}
      </nav>}
    </section>
  );
}
