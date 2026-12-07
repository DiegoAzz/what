"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Clock3, CookingPot, CreditCard, Trash2, Truck } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import {
  orderAttentionGroups, readyTableRoundsLabel, type DashboardOrder, type OrderAttentionAction, type OrderAttentionCounts, type OrderAttentionGroup,
} from "@/lib/order-attention";
import { orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel } from "@/lib/order-fulfillment";
import { orderItemKey, orderItemOptions, orderProductNames } from "@/lib/order-items";
import { paymentMethodLabel } from "@/lib/payment-methods";
import type { DeliveryDriver } from "@/lib/delivery-drivers";
import { DeliveryDispatch } from "@/components/DeliveryDrivers";
import OrderObservations from "@/components/OrderObservations";

const actions = {
  verify_payment: { label: "Pago por verificar", button: "Confirmar pago", status: "paid", icon: CreditCard, color: "text-amber-300" },
  collect: { label: "Pendiente de cobro", button: "Registrar cobro", status: "paid", icon: CreditCard, color: "text-amber-300" },
  prepare: { label: "Por preparar", button: "Pasar a cocina", status: "preparing", icon: CookingPot, color: "text-orange-300" },
  ready: { label: "En cocina", button: "Marcar listo y avisar", status: "ready", icon: CookingPot, color: "text-orange-300" },
  dispatch: { label: "Listo para despacho", button: "Despachar", status: "on_the_way", icon: Truck, color: "text-sky-300" },
  complete: { label: "Por completar", button: "Completar pedido", status: "delivered", icon: CheckCircle2, color: "text-emerald-300" },
} as const;

function waitingTime(since: string | undefined, asOf: string) {
  if (!since) return null;
  const minutes = Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(since)) / 60000));
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 1) return "Menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
  return `${Math.floor(hours / 24)} d ${hours % 24 ? `${hours % 24} h` : ""}`.trim();
}

type OrderActions = {
  drivers: DeliveryDriver[];
  onReceipt: (id: string) => void;
  onDelete: (id: string) => void;
  onAdvance: (order: DashboardOrder, status: string, driverId?: string) => Promise<boolean>;
};

function AttentionOrder({ order, next, kitchen, asOf, currency, drivers, onReceipt, onDelete, onAdvance }: OrderActions & {
  order: DashboardOrder;
  next: Exclude<OrderAttentionAction, "serve_table">;
  kitchen: boolean;
  asOf: string;
  currency: string;
}) {
  const [working, setWorking] = useState(false);
  const action = actions[next];
  const Icon = action.icon;
  const canReviewReceipt = next === "verify_payment" && Boolean(order.receipt_id);
  const time = waitingTime(order.attention_since, asOf);
  const completion = orderCompletedLabel(order.fulfillment_mode).toLowerCase();
  const actionLabel = canReviewReceipt ? "Ver comprobante" : next === "complete" ? `Marcar ${completion}` : action.button;
  const stepLabel = next === "complete"
    ? order.status === "ready" ? orderReadyLabel(order.fulfillment_mode) : `Por marcar ${completion}`
    : action.label;
  const modality = order.type === "fisico" ? orderFulfillmentLabels[order.fulfillment_mode ?? "delivery"] : "Pedido digital";
  const customerName = order.customer_data?.nombre;
  const name = order.table_name || customerName || (order.customer_phone.startsWith("web:") ? "Cliente web" : order.customer_phone);
  const location = order.fulfillment_mode === "dine_in" && !order.table_name ? `${modality} · Sin mesa` : modality;
  const deleteAction = (
    <button type="button" disabled={working} aria-label={`Eliminar pedido #${order.id.slice(0, 8).toUpperCase()}`} title="Eliminar pedido"
      onClick={() => onDelete(order.id)} className="grid size-10 shrink-0 place-items-center rounded-lg border border-slate-700 text-rose-300 hover:bg-rose-950 disabled:opacity-50">
      <Trash2 className="size-4" aria-hidden="true" />
    </button>
  );

  async function proceed() {
    if (canReviewReceipt) {
      onReceipt(order.id);
      return;
    }
    if (next === "verify_payment" && !window.confirm("¿Ya verificaste el pago de este pedido?")) return;
    if (next === "collect" && !window.confirm("¿Ya recibiste el pago de este pedido?")) return;
    setWorking(true);
    try {
      await onAdvance(order, action.status);
    } finally {
      setWorking(false);
    }
  }

  if (kitchen) {
    return (
      <li className="flex min-w-0 flex-col rounded-xl border border-slate-700 bg-slate-950">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-slate-800 px-3 py-3 sm:px-4">
          <div className="min-w-0">
            <p className="text-lg font-bold text-white [overflow-wrap:anywhere]">{order.table_name ?? location}</p>
            <p className="mt-0.5 text-xs text-slate-300 [overflow-wrap:anywhere]">
              <span className="font-mono">#{order.id.slice(0, 8).toUpperCase()}</span> · {order.table_name ? modality : name}
              {order.table_name && customerName ? ` · ${customerName}` : ""}
            </p>
          </div>
          <span className={`inline-flex items-center gap-1.5 self-center text-sm font-semibold ${action.color}`}>
            <Icon className="size-4" aria-hidden="true" />{stepLabel}
          </span>
        </div>
        <div className="flex-1 space-y-2 px-3 py-3 sm:px-4">
          {order.items?.length ? order.items.map((item) => (
            <div key={orderItemKey(item)} className="flex items-start gap-2 text-white">
              <span className="shrink-0 rounded-md bg-slate-800 px-2 py-0.5 text-base font-bold tabular-nums">{item.quantity} ×</span>
              <div className="min-w-0 pt-0.5 [overflow-wrap:anywhere]">
                <p className="text-base font-semibold">{item.name}</p>
                {item.options?.length ? <p className="text-sm font-medium text-amber-200">{orderItemOptions(item)}</p> : null}
              </div>
            </div>
          )) : <p className="font-semibold text-white [overflow-wrap:anywhere]">{order.product_name}</p>}
          <OrderObservations note={order.observations} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-3 py-3 sm:px-4">
          {time && <time dateTime={order.attention_since} aria-label={`En este estado: ${time}`} className="inline-flex items-center gap-1.5 text-xs text-slate-400"><Clock3 className="size-3.5" aria-hidden="true" />{time}</time>}
          {deleteAction}
          <button type="button" disabled={working} onClick={() => void proceed()}
            className="ml-auto min-h-11 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50">
            {working ? "Guardando…" : actionLabel}
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_auto] sm:items-center sm:gap-4 sm:px-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-mono text-slate-300">#{order.id.slice(0, 8).toUpperCase()}</span>
          <span className="text-slate-400">{location}</span>
        </div>
        <p className="mt-1 break-words text-sm font-semibold text-white">
          {orderProductNames(order.items ?? [], order.product_name)}
        </p>
        <p className="mt-0.5 break-words text-xs text-slate-300">{name} <span className="text-emerald-300">· {formatMoney(order.total, currency)}</span></p>
        {order.payment_method && (
          <p className="mt-0.5 text-xs text-slate-400">{paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode)}</p>
        )}
        {order.status === "ready" && next === "collect" && <p className="text-xs font-semibold text-emerald-300">{orderReadyLabel(order.fulfillment_mode)}</p>}
        {order.driver_name && <p className="mt-0.5 text-xs text-slate-400">Domiciliario: {order.driver_name}</p>}
        <OrderObservations note={order.observations} />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-col sm:items-start">
        <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${action.color}`}>
          <Icon className="size-4 shrink-0" aria-hidden="true" />{stepLabel}
        </span>
        {time && (
          <time dateTime={order.attention_since} aria-label={`En este estado: ${time}`} className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />{time}
          </time>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {deleteAction}
        {order.type === "fisico" && (
          <Link href={`/pedido/${order.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-700 px-2.5 text-xs text-slate-200 hover:bg-slate-800">
            Rastreo <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        )}
        {next === "dispatch" ? (
          <DeliveryDispatch drivers={drivers} enRoute={false} currentDriver={order.delivery_driver_id}
            onDispatch={(id) => onAdvance(order, action.status, id)} />
        ) : (
          <button type="button" disabled={working} onClick={() => void proceed()} className="min-h-10 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50">
            {working ? "Guardando…" : actionLabel}
          </button>
        )}
      </div>
    </li>
  );
}

export default function OrderAttentionList({ orders, group, counts, asOf, currency, loading, hasError, drivers, onGroupChange, onReceipt, onDelete, onAdvance, onOpenBill }: OrderActions & {
  orders: DashboardOrder[];
  group: OrderAttentionGroup;
  counts: OrderAttentionCounts | null;
  asOf: string;
  currency: string;
  loading: boolean;
  hasError: boolean;
  onGroupChange: (group: OrderAttentionGroup) => void;
  onOpenBill: (orderId: string) => void;
}) {
  return (
    <>
      <div aria-label="Tipos de atención" className="flex flex-wrap gap-2 border-b border-slate-800 px-3 py-2.5">
        {orderAttentionGroups.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={group === value} disabled={loading} onClick={() => onGroupChange(value)}
            className="min-h-9 rounded-full border border-slate-700 px-3 text-xs font-semibold text-slate-300 hover:bg-slate-800 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200">
            {label}{counts ? ` (${counts[value]})` : ""}
          </button>
        ))}
      </div>
      {loading && !orders.length && <p role="status" className="px-4 py-6 text-center text-sm text-slate-400">Cargando pedidos…</p>}
      {!orders.length && !loading && !hasError && (
        <p className="px-4 py-8 text-center text-sm text-slate-400">
          {group === "all" ? "No hay pedidos que requieran atención." : "No hay pedidos en este grupo."}
        </p>
      )}
      <ul aria-label={group === "kitchen" ? "Comandas de cocina" : "Pedidos por atender"}
        className={group === "kitchen" ? "grid gap-3 bg-slate-900 p-3 md:grid-cols-2 xl:grid-cols-3" : "divide-y divide-slate-800"}>
        {orders.map((order) => order.next_action === "serve_table" ? (
          <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="font-semibold text-white">{order.table_name || "Comanda de mesa"} <span className="ml-1 font-mono text-xs font-normal text-slate-400">#{order.id.slice(0, 8).toUpperCase()}</span></p>
              <p className="mt-1 text-sm font-semibold text-emerald-300">{readyTableRoundsLabel(order.ready_rounds ?? 0)}</p>
            </div>
            <button type="button" onClick={() => onOpenBill(order.id)}
              className="min-h-10 rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-slate-950 hover:bg-emerald-400">Ver comanda</button>
          </li>
        ) : order.next_action && (
          <AttentionOrder key={`${order.id}:${order.next_action}`} order={order} next={order.next_action} kitchen={group === "kitchen"} asOf={asOf} currency={currency}
            drivers={drivers} onReceipt={onReceipt} onDelete={onDelete} onAdvance={onAdvance} />
        ))}
      </ul>
    </>
  );
}
