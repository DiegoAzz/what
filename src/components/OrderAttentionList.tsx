"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Clock3, CookingPot, CreditCard, Truck } from "lucide-react";
import { formatMoney } from "@/lib/currency";
import {
  orderAttentionGroups, type DashboardOrder, type OrderAttentionAction, type OrderAttentionCounts, type OrderAttentionGroup,
} from "@/lib/order-attention";
import { orderCompletedLabel, orderFulfillmentLabels } from "@/lib/order-fulfillment";
import { paymentMethodLabel } from "@/lib/payment-methods";
import type { DeliveryDriver } from "@/lib/delivery-drivers";
import { DeliveryDispatch } from "@/components/DeliveryDrivers";
import OrderObservations from "@/components/OrderObservations";

const actions = {
  verify_payment: { label: "Pago por verificar", button: "Confirmar pago", status: "paid", icon: CreditCard, color: "text-amber-300" },
  collect: { label: "Pendiente de cobro", button: "Registrar cobro", status: "paid", icon: CreditCard, color: "text-amber-300" },
  prepare: { label: "Por preparar", button: "Pasar a cocina", status: "preparing", icon: CookingPot, color: "text-orange-300" },
  ready: { label: "En cocina", button: "Marcar listo", status: "ready", icon: CookingPot, color: "text-orange-300" },
  dispatch: { label: "En preparación para domicilio", button: "Despachar", status: "on_the_way", icon: Truck, color: "text-sky-300" },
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
  onAdvance: (order: DashboardOrder, status: string, driverId?: string) => Promise<boolean>;
};

function AttentionOrder({ order, next, asOf, currency, drivers, onReceipt, onAdvance }: OrderActions & {
  order: DashboardOrder;
  next: OrderAttentionAction;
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
  const stepLabel = next === "complete" ? `Por marcar ${completion}` : action.label;
  const modality = order.type === "fisico" ? orderFulfillmentLabels[order.fulfillment_mode ?? "delivery"] : "Pedido digital";
  const name = order.table_name || order.customer_data?.nombre || (order.customer_phone.startsWith("web:") ? "Cliente web" : order.customer_phone);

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

  return (
    <li className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_auto] sm:items-center sm:gap-4 sm:px-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-mono text-slate-300">#{order.id.slice(0, 8).toUpperCase()}</span>
          <span className="text-slate-400">{modality}</span>
        </div>
        <p className="mt-1 break-words text-sm font-semibold text-white">
          {order.items?.length ? order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ") : order.product_name}
        </p>
        <p className="mt-0.5 break-words text-xs text-slate-300">{name} <span className="text-emerald-300">· {formatMoney(order.total, currency)}</span></p>
        {order.payment_method && (
          <p className="mt-0.5 text-xs text-slate-400">{paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode)}</p>
        )}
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

export default function OrderAttentionList({ orders, group, counts, asOf, currency, loading, hasError, drivers, onGroupChange, onReceipt, onAdvance }: OrderActions & {
  orders: DashboardOrder[];
  group: OrderAttentionGroup;
  counts: OrderAttentionCounts | null;
  asOf: string;
  currency: string;
  loading: boolean;
  hasError: boolean;
  onGroupChange: (group: OrderAttentionGroup) => void;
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
      <ul aria-label="Pedidos por atender" className="divide-y divide-slate-800">
        {orders.map((order) => order.next_action && (
          <AttentionOrder key={`${order.id}:${order.next_action}`} order={order} next={order.next_action} asOf={asOf} currency={currency}
            drivers={drivers} onReceipt={onReceipt} onAdvance={onAdvance} />
        ))}
      </ul>
    </>
  );
}
