"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ClipboardPlus } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import { orderItemLabel } from "@/lib/order-items";
import { centsForUnits, remainingTableItems, tablePaymentLabels, type TableBill, type TableBillAllocation, type TablePaymentMethod, type TableRoundStatus } from "@/lib/table-bills";

const control = "min-h-10 rounded-lg border border-slate-700 px-3 text-sm font-semibold text-slate-100 hover:bg-slate-800 disabled:opacity-50";
const input = "min-h-10 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2 text-base text-slate-100";
const stage: Record<TableRoundStatus, string> = {
  pending: "Recibida", preparing: "En cocina", ready: "Lista", delivered: "Servida", cancelled: "Cancelada",
};
const nextStage = {
  pending: { status: "preparing", label: "En cocina" },
  preparing: { status: "ready", label: "Marcar lista" },
  ready: { status: "delivered", label: "Marcar servida" },
} as const;
type BillAction = { action: "round"; roundId: string; status: TableRoundStatus } | {
  action: "collect"; requestId: string; revision: number; payer: string; method: TablePaymentMethod; allocations: TableBillAllocation[] | null;
};
class BillRejected extends Error {}

export default function TableBillsPanel({ businessId, focusId, focusClosed, showTakeOrder = true }: {
  businessId: string; focusId?: string; focusClosed?: boolean; showTakeOrder?: boolean;
}) {
  const [closed, setClosed] = useState(Boolean(focusClosed));
  const [bills, setBills] = useState<TableBill[] | null>(null);
  const [error, setError] = useState("");
  const readVersion = useRef(0);
  const scrollTarget = useRef<string | undefined>(undefined);
  const params = new URLSearchParams({ businessId, view: closed ? "closed" : "open" });
  if (focusId && closed === Boolean(focusClosed)) params.set("orderId", focusId);
  const endpoint = `/api/client/comandas?${params}`;
  const load = useCallback(async (signal?: AbortSignal) => {
    const version = ++readVersion.current;
    try {
      const res = await fetch(endpoint, { cache: "no-store", signal });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No pudimos cargar las comandas.");
      if (version !== readVersion.current || signal?.aborted) return;
      setBills(data.bills);
      setError("");
    } catch (cause) {
      if (!signal?.aborted && version === readVersion.current) setError(cause instanceof Error ? cause.message : "No pudimos cargar las comandas.");
    }
  }, [endpoint]);

  useEffect(() => {
    const abort = new AbortController();
    const read = () => void load(abort.signal);
    const readVisible = () => { if (!document.hidden) read(); };
    read();
    const timer = window.setInterval(read, 5000);
    document.addEventListener("visibilitychange", readVisible);
    window.addEventListener("focus", readVisible);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", readVisible);
      window.removeEventListener("focus", readVisible);
    };
  }, [load]);

  useEffect(() => {
    if (!focusId || scrollTarget.current === focusId || !bills?.some(({ id }) => id === focusId)) return;
    document.getElementById(`comanda-${focusId}`)?.scrollIntoView({ block: "nearest" });
    scrollTarget.current = focusId;
  }, [bills, focusId]);

  function selectView(view: boolean) {
    if (view === closed) return;
    ++readVersion.current;
    setBills(null);
    setClosed(view);
  }

  async function send(orderId: string, action: BillAction) {
    const res = await fetch("/api/client/comandas", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...action, orderId, businessId }),
    });
    const data = await res.json().catch(() => null);
    await load();
    if (res.status >= 500 || (res.ok && data?.ok !== true)) {
      throw new Error("No pudimos confirmar el cambio. Reintenta para consultar el resultado.");
    }
    if (!res.ok) {
      throw new BillRejected(data?.error || "No se pudo actualizar la comanda.");
    }
  }

  return (
    <section aria-label="Comandas de mesa" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${control} aria-pressed:border-emerald-500 aria-pressed:text-emerald-300`} aria-pressed={!closed} onClick={() => selectView(false)}>En curso</button>
        <button type="button" className={`${control} aria-pressed:border-emerald-500 aria-pressed:text-emerald-300`} aria-pressed={closed} onClick={() => selectView(true)}>Cerradas recientes</button>
        {showTakeOrder && <Link href={`/mesero?businessId=${businessId}`} prefetch={false} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-400 px-3 text-sm font-bold text-slate-950 hover:bg-emerald-300"><ClipboardPlus className="size-4" /> Tomar pedido</Link>}
        {showTakeOrder && <Link href={`/mesero?businessId=${businessId}&vista=historial`} prefetch={false}
          className={`${control} inline-flex items-center`}>Historial de atención</Link>}
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-950/60 p-3 text-sm text-rose-200">{error}</p>}
      {!bills && !error && <p role="status" className="text-sm text-slate-400">Cargando comandas…</p>}
      {bills?.length === 0 && <p className="rounded-xl border border-slate-800 p-4 text-sm text-slate-400">{closed ? "Todavía no hay comandas cerradas." : "No hay comandas en curso."}</p>}
      {bills?.map((bill) => <BillCard key={bill.id} bill={bill} businessId={businessId} onAction={(action) => send(bill.id, action)} />)}
    </section>
  );
}

function BillCard({ bill, businessId, onAction }: { bill: TableBill; businessId: string; onAction: (action: BillAction) => Promise<void> }) {
  const [mode, setMode] = useState<"full" | "split" | null>(null);
  const [payer, setPayer] = useState("");
  const [method, setMethod] = useState<TablePaymentMethod>("cash");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pendingPayment, setPendingPayment] = useState<BillAction | null>(null);
  const sending = useRef(false);
  const open = !bill.paidAt && bill.status !== "cancelled";
  const billItems = bill.rounds.filter((round) => round.status !== "cancelled").flatMap((round) => round.items);
  const remaining = remainingTableItems(billItems, bill.payments);
  const waitingForPayment = pendingPayment !== null;
  const roundOf = new Map(bill.rounds.flatMap((round, index) => round.items.map(({ lineId }) => [lineId, index + 1] as const)));
  const paid = bill.payments.reduce((total, payment) => total + payment.amountCents, 0);
  const balance = remaining.reduce((total, item) => total + centsForUnits(item, item.quantity), 0);
  const selected = remaining.flatMap((item) => {
    const quantity = Math.min(item.quantity, quantities[item.lineId] ?? 0);
    return quantity > 0 ? [{ lineId: item.lineId, quantity, amount: centsForUnits(item, quantity) }] : [];
  });
  const paymentTotal = mode === "full" ? balance : selected.reduce((total, item) => total + item.amount, 0);
  const money = (cents: number) => formatMoney(cents / 100, bill.currency);

  function clearPayment() {
    setPendingPayment(null);
    setMode(null);
    setPayer("");
    setQuantities({});
  }

  async function apply(action: BillAction) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await onAction(action);
      if (action.action === "collect") clearPayment();
    } catch (cause) {
      if (cause instanceof BillRejected) setPendingPayment(null);
      setError(cause instanceof Error ? cause.message : "No se pudo actualizar la comanda.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingPayment) {
      void apply(pendingPayment);
      return;
    }
    if (!mode || (mode === "split" && (!selected.length || !payer.trim()))) return;
    const allocations = mode === "full" ? null : selected.map(({ lineId, quantity }) => ({ lineId, quantity }));
    const action = { action: "collect" as const, requestId: crypto.randomUUID(), revision: bill.revision, method, payer: payer.trim(), allocations };
    setPendingPayment(action);
    void apply(action);
  }

  return (
    <article id={`comanda-${bill.id}`} className="scroll-mt-3 space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">{bill.tableName}</h3>
          <p className="text-xs text-slate-400">Comanda #{bill.id.slice(0, 8).toUpperCase()}</p>
          {open && bill.requestedAt && <p className="mt-1 text-sm font-semibold text-amber-300">La mesa pidió la cuenta</p>}
          {!open && <p className="mt-1 text-sm font-semibold text-emerald-300">{bill.paidAt ? "Cuenta pagada" : "Comanda cancelada"}</p>}
        </div>
        <dl className="space-y-1 text-sm tabular-nums">
          <div className="flex justify-between gap-4"><dt className="text-slate-400">Consumo</dt><dd>{formatMoney(bill.total, bill.currency)}</dd></div>
          {bill.payments.length > 0 && <div className="flex justify-between gap-4"><dt className="text-slate-400">Cobrado</dt><dd>{money(paid)}</dd></div>}
          {open && <div className="flex justify-between gap-4 font-bold text-emerald-300"><dt>Saldo pendiente</dt><dd>{money(balance)}</dd></div>}
        </dl>
      </header>
      <ol className="grid gap-2 sm:grid-cols-2" aria-label="Tandas para cocina">
        {bill.rounds.map((round, index) => {
          const action = round.status === "pending" || round.status === "preparing" || round.status === "ready" ? nextStage[round.status] : null;
          return <li key={round.id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold"><span>Tanda {index + 1}</span><span className="text-emerald-300">{stage[round.status]}</span></div>
            {round.orderedBy && <p className="text-xs text-slate-400">{round.orderedBy}</p>}
            <ul className="space-y-1 text-sm text-slate-200">{round.items.map((item) => <li key={item.lineId}>{orderItemLabel(item)}</li>)}</ul>
            {round.observations && <p className="whitespace-pre-wrap text-sm text-amber-200">{round.observations}</p>}
            {action && <div className="flex flex-wrap gap-2">
              <button type="button" className={control} disabled={busy} onClick={() => void apply({ action: "round", roundId: round.id, status: action.status })}>{action.label}</button>
              {open && round.status === "pending" && <button type="button" className={`${control} text-rose-300`} disabled={busy} onClick={() => {
                if (window.confirm("¿Cancelar esta tanda y devolver sus unidades al inventario?")) void apply({ action: "round", roundId: round.id, status: "cancelled" });
              }}>Cancelar tanda</button>}
            </div>}
          </li>;
        })}
      </ol>
      {bill.payments.length > 0 && <details className="rounded-xl border border-slate-700 p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Cobros registrados ({bill.payments.length})</summary>
        <ul className="mt-2 space-y-2">{bill.payments.map((payment) => <li key={payment.id} className="rounded-lg bg-slate-950/60 p-2">
          <p className="font-semibold">{payment.payer || "Cuenta de la mesa"} · {money(payment.amountCents)} · {tablePaymentLabels[payment.method]}</p>
          <ul className="text-slate-400">{payment.allocations.map(({ lineId, quantity }) => {
            const item = billItems.find((line) => line.lineId === lineId);
            return item ? <li key={lineId}>{orderItemLabel({ ...item, quantity })}</li> : null;
          })}</ul>
        </li>)}</ul>
      </details>}
      {(open || waitingForPayment) && <div className="space-y-3 border-t border-slate-800 pt-3">
        <div className="flex flex-wrap gap-2">
          {open && !waitingForPayment && <Link href={`/mesero?businessId=${businessId}&mesa=${bill.tableId}&comanda=${bill.id}`} prefetch={false} className={`${control} inline-flex items-center gap-2`}><ClipboardPlus className="size-4" /> Agregar tanda</Link>}
          <button type="button" disabled={busy || waitingForPayment} className={`${control} aria-pressed:border-emerald-500`} aria-pressed={mode === "full"} onClick={() => setMode("full")}>Cobrar saldo completo</button>
          <button type="button" disabled={busy || waitingForPayment} className={`${control} aria-pressed:border-emerald-500`} aria-pressed={mode === "split"} onClick={() => setMode("split")}>Separar cuenta</button>
        </div>
        {mode && <form aria-label={mode === "split" ? "Cobro por persona" : "Cobro de la mesa"} onSubmit={pay} className="space-y-3 rounded-xl border border-emerald-900 bg-slate-950/70 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {mode === "split" && <label className="grid gap-1 text-sm">Nombre de quien paga<input required maxLength={80} disabled={waitingForPayment} value={payer} onChange={(event) => setPayer(event.target.value)} className={input} /></label>}
            <label className="grid gap-1 text-sm">Forma de pago<select value={method} disabled={waitingForPayment} onChange={(event) => setMethod(event.target.value as TablePaymentMethod)} className={input}>
              {Object.entries(tablePaymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </div>
          {mode === "split" && <ul className="divide-y divide-slate-800 text-sm">{remaining.map((item) => <li key={item.lineId}>
            <label className="grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-3 py-2">
              <span>{orderItemLabel(item)} <span className="block text-xs text-slate-400">Tanda {roundOf.get(item.lineId)} · {money(centsForUnits(item, 1))} por unidad</span></span>
              <input type="number" min={0} max={item.quantity} inputMode="numeric" aria-label={`Unidades a cobrar de ${item.name}, tanda ${roundOf.get(item.lineId)}`}
                disabled={waitingForPayment} value={Math.min(quantities[item.lineId] ?? 0, item.quantity)} className={`${input} text-center`} onChange={(event) => {
                  setQuantities((draft) => ({ ...draft, [item.lineId]: Math.max(0, Math.min(item.quantity, Math.trunc(Number(event.target.value)) || 0)) }));
                }} />
            </label>
          </li>)}</ul>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || (!waitingForPayment && mode === "split" && (!selected.length || !payer.trim()))} className="min-h-10 rounded-lg bg-emerald-400 px-4 text-sm font-bold text-slate-950 disabled:opacity-45">
              {busy ? "Guardando…" : waitingForPayment ? "Reintentar registro" : `Registrar cobro de ${money(paymentTotal)}`}
            </button>
            <button type="button" disabled={busy || waitingForPayment} className={control} onClick={clearPayment}>Volver</button>
          </div>
        </form>}
      </div>}
      {error && <p role="alert" className="rounded-lg bg-rose-950/60 p-2 text-sm text-rose-200">{error}</p>}
    </article>
  );
}
