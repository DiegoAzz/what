"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, LayoutGrid } from "lucide-react";
import type { StaffDiningTable } from "@/lib/staff-table-draft";
import "./DiningRoom.css";

export default function DiningRoom({ tables, home }: { tables: StaffDiningTable[]; home: string }) {
  const router = useRouter();
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const timer = window.setInterval(refresh, 10000);
    return () => window.clearInterval(timer);
  }, [router]);

  const occupied = tables.filter(({ billId }) => billId).length;
  const free = tables.filter(({ billId, hasDraft }) => !billId && !hasDraft).length;
  const drafts = tables.filter(({ hasDraft }) => hasDraft).length;
  const myTables = tables.filter(({ attended, hasDraft }) => attended || hasDraft);
  const visible = mine ? myTables : tables;
  return (
    <div className="staff-room">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-900/65 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-emerald-400/15 text-emerald-200"><LayoutGrid className="size-5" aria-hidden="true" /></span>
          <h2 id="staff-tables" className="text-xl font-semibold tracking-tight text-emerald-50">Salón de mesas</h2>
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-2 text-xs sm:gap-x-6">
          <div className="flex items-baseline gap-1.5 text-slate-300"><dt>Libres</dt><dd className="font-semibold tabular-nums text-white">{free}</dd></div>
          <div className="flex items-baseline gap-1.5 text-slate-300"><dt>Comandas abiertas</dt><dd className="font-semibold tabular-nums text-emerald-300">{occupied}</dd></div>
          <div className="flex items-baseline gap-1.5 text-slate-300"><dt>Mis borradores</dt><dd className="font-semibold tabular-nums text-amber-200">{drafts}</dd></div>
        </dl>
      </div>
      {tables.length > 0 && <div className="flex flex-wrap gap-2 px-4 pt-4 sm:px-6">
        <button type="button" aria-pressed={!mine} onClick={() => setMine(false)}
          className="min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold aria-pressed:bg-emerald-100 aria-pressed:text-emerald-950">Todas las mesas</button>
        <button type="button" aria-pressed={mine} onClick={() => setMine(true)}
          className="min-h-10 rounded-lg border border-white/15 px-3 text-sm font-semibold aria-pressed:bg-emerald-100 aria-pressed:text-emerald-950">Mis mesas ({myTables.length})</button>
      </div>}
      {visible.length ? (
        <ul className="grid grid-cols-2 gap-2.5 px-3 py-4 sm:grid-cols-3 sm:gap-4 sm:px-6 sm:py-6 lg:grid-cols-4">
          {visible.map((table, index) => {
            const name = /^\d+$/.test(table.name) ? `Mesa ${table.name}` : table.name;
            const status = table.requested ? "Pidió la cuenta" : table.billId ? "Comanda abierta" : table.hasDraft ? "Borrador guardado" : "Libre";
            const state = table.hasDraft || table.requested ? "attention" : table.billId ? "occupied" : "free";
            const action = table.hasDraft ? "Retomar pedido" : table.billId ? "Agregar tanda" : "Tomar pedido";
            const href = `${home}&mesa=${table.id}${table.billId ? `&comanda=${table.billId}` : ""}`;
            return (
              <li key={table.id} className="min-w-0">
                <Link href={href} prefetch={false} aria-label={`${name} ${action}`} aria-describedby={`table-state-${table.id}`}
                  data-state={state} className="staff-room-card" style={{ "--entrance": `${Math.min(index, 9) * 38}ms` } as CSSProperties}>
                  <span className="staff-room-table" aria-hidden="true">
                    <i className="staff-room-chair-top" /><i className="staff-room-chair-bottom" /><i className="staff-room-chair-left" /><i className="staff-room-chair-right" />
                    <span className="staff-room-top"><span /><span /></span>
                  </span>
                  <span className="block min-w-0 px-3 pb-3 sm:px-4 sm:pb-4">
                    <span className="block truncate text-base font-semibold text-white" title={name}>{name}</span>
                    <span id={`table-state-${table.id}`} className="staff-room-status"><span aria-hidden="true" />{status}</span>
                    {table.attended && <span className="mt-1 block text-xs text-emerald-200">Atendida por ti</span>}
                    <span className="mt-2 flex min-h-6 items-center justify-between gap-1 border-t border-white/10 pt-2 text-xs font-semibold text-slate-200">{action}<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" /></span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <p className="p-6 text-sm text-slate-300">{mine ? "Todavía no tienes mesas en atención." : "El restaurante todavía no tiene mesas activas."}</p>}
    </div>
  );
}
