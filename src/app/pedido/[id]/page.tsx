"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { formatMoney } from "@/lib/currency";
import { itemSubtotal, orderItemKey, orderItemOptions, type OrderItem } from "@/lib/order-items";
import { isLocalFulfillment, orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import { CheckCircle2, Clock, CreditCard, MapPin, Package, Phone, Truck, Utensils, UtensilsCrossed } from "lucide-react";
import OrderReadyAlert from "@/components/OrderReadyAlert";
import CustomerOrderCorrection, { type OrderCorrection } from "@/components/CustomerOrderCorrection";

const OsmDeliveryMap = dynamic(() => import("@/components/OsmDeliveryMap"), { ssr: false });

interface TrackOrder {
  id: string;
  shortId: string;
  businessName: string;
  currency: string;
  productName: string;
  items?: OrderItem[];
  subtotal: number;
  shipping: number;
  total: number;
  status: "pending" | "paid" | "preparing" | "ready" | "on_the_way" | "shipped" | "delivered" | "cancelled";
  fulfillmentMode: OrderFulfillment | null;
  tableName: string | null;
  registeredTable: boolean;
  driverName: string | null;
  driverPhone: string | null;
  customerFirstName: string;
  ciudad: string;
  direccion: string;
  distanceKm: string | null;
  durationMin: string | null;
  customerLat: number | null;
  customerLng: number | null;
  storeLat: number | null;
  storeLng: number | null;
  storeAddress: string;
  createdAt: string;
  statusUpdatedAt: string;
  wompiCheckoutUrl: string | null;
  paymentMethod: PaymentMethod | null;
  transferProvider: TransferProvider | null;
  paidAt: string | null;
  correction: OrderCorrection | null;
  tableBill: { open: boolean; requested: boolean; canRequest: boolean; paidCents: number; addHref: string } | null;
}

const STEPS = [
  { key: "paid", label: "Confirmado / Pagado", icon: CheckCircle2 },
  { key: "preparing", label: "En preparación", icon: UtensilsCrossed },
  { key: "on_the_way", label: "En camino", icon: Truck },
  { key: "delivered", label: "Entregado", icon: Package },
];

const LOCAL_STEPS = [
  { key: "paid", label: "Confirmado", icon: CheckCircle2 },
  STEPS[1],
  { key: "ready", label: "Listo en el local", icon: Package },
  { key: "delivered", label: "Servido", icon: Utensils },
];

const PICKUP_STEPS = [
  LOCAL_STEPS[0],
  LOCAL_STEPS[1],
  { key: "ready", label: orderReadyLabel("pickup"), icon: Package },
  { key: "delivered", label: orderCompletedLabel("pickup"), icon: CheckCircle2 },
];

function getStepIndex(status: TrackOrder["status"], local: boolean): number {
  if (status === "pending") return 0;
  if (status === "paid") return 1;
  if (status === "preparing" || (!local && status === "ready")) return 2;
  if (status === "ready" || status === "on_the_way" || status === "shipped") return 3;
  if (status === "delivered") return 4;
  return -1;
}

export default function PublicOrderTrackerPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id?.toLowerCase() || "";
  const [tracking, setTracking] = useState<{ id: string; order: TrackOrder | null; error: string } | null>(null);
  const order = tracking?.id === id ? tracking.order : null;
  const errorMsg = tracking?.id === id ? tracking.error : "";
  const refresh = useRef<(() => void) | null>(null);
  const [requestingBill, setRequestingBill] = useState(false);
  const [billError, setBillError] = useState("");

  async function askForBill() {
    if (requestingBill) return;
    setRequestingBill(true);
    setBillError("");
    try {
      const res = await fetch(`/api/public/pedido/${encodeURIComponent(id)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "requestBill" }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "No pudimos avisar al personal.");
      setTracking((current) => current?.order?.tableBill && current.id === id
        ? { ...current, order: { ...current.order, tableBill: { ...current.order.tableBill, requested: true } } } : current);
      refresh.current?.();
    } catch (error) {
      setBillError(error instanceof Error ? error.message : "No pudimos avisar al personal.");
    } finally {
      setRequestingBill(false);
    }
  }

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let busy = false;
    let terminal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      clearTimeout(timer);
      if (busy || document.hidden || terminal || controller.signal.aborted) return;
      busy = true;
      let delay = 5000;
      try {
        const response = await fetch(`/api/public/pedido/${encodeURIComponent(id)}`, {
          cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          terminal = response.status === 404 || response.status === 400;
          setTracking((previous) => ({
            id, order: !terminal && previous?.id === id ? previous.order : null,
            error: data.error || "No se pudo actualizar el pedido.",
          }));
          return;
        }
        const updated: TrackOrder = data.order;
        terminal = !updated.tableBill?.open && (updated.status === "delivered" || updated.status === "cancelled");
        if (updated.status === "preparing") delay = 3000;
        setTracking({ id, order: updated, error: "" });
      } catch {
        if (!controller.signal.aborted) setTracking((previous) => ({
          id, order: previous?.id === id ? previous.order : null,
          error: "Se perdió la conexión. Volveremos a consultar el estado.",
        }));
      } finally {
        busy = false;
        if (!terminal && !document.hidden && !controller.signal.aborted) timer = setTimeout(load, delay);
      }
    };
    const onPush = (event: MessageEvent) => {
      if (event.data?.kind === "order-ready" && event.data.orderId === id) void load();
    };
    refresh.current = () => void load();
    void load();
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    navigator.serviceWorker?.addEventListener("message", onPush);
    return () => {
      refresh.current = null;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
      navigator.serviceWorker?.removeEventListener("message", onPush);
    };
  }, [id]);

  if (errorMsg && !order) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center text-sm max-w-md w-full">
          {errorMsg}
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center p-6 text-sm">
        Cargando seguimiento en vivo...
      </main>
    );
  }

  const local = isLocalFulfillment(order.fulfillmentMode);
  const currentStep = getStepIndex(order.status, local);
  const pickup = order.fulfillmentMode === "pickup";
  const steps = pickup ? PICKUP_STEPS : local ? LOCAL_STEPS : STEPS;

  return (
    <main className="min-h-dvh bg-slate-950 px-3 py-4 text-slate-100 sm:p-6">
      <div className="mx-auto max-w-2xl space-y-3 sm:space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wider text-emerald-400 font-semibold">
              {order.tableBill ? order.tableBill.open ? "Comanda abierta" : "Comanda cerrada" : pickup ? "Pedido para recoger" : local ? "Seguimiento del pedido en el local" : "Seguimiento del pedido"}
            </div>
            <h1 className="mt-1 text-xl font-bold leading-tight text-white [overflow-wrap:anywhere]">
              {order.businessName}
              <span className="hidden sm:inline"> · </span>
              <span className="mt-1 block text-base sm:mt-0 sm:inline sm:text-xl">{order.tableBill ? "Comanda" : "Pedido"} #{order.shortId}</span>
            </h1>
            <p className="mt-1.5 text-xs text-slate-400 [overflow-wrap:anywhere]">
              {order.tableName ? order.tableName : `Hola ${order.customerFirstName}`} · El estado se actualiza automáticamente.
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-xs text-slate-400">
            <Clock className={`size-3.5 ${errorMsg ? "text-amber-300" : "text-emerald-400"}`} />
            {errorMsg ? "Reconectando" : "En línea"}
          </span>
        </header>

        {order.tableBill && <section aria-label="Cuenta de la mesa" className="space-y-3 rounded-xl border border-emerald-900 bg-emerald-950/40 p-4 text-sm">
          {order.tableBill.open ? <p><strong>Saldo pendiente</strong> {formatMoney((Math.round(order.total * 100) - order.tableBill.paidCents) / 100, order.currency)}</p>
            : <p className="font-semibold">{order.paidAt ? "Cuenta pagada" : "Comanda cancelada"}</p>}
          <div className="flex flex-wrap gap-2">
            <a href={order.tableBill.addHref} className="inline-flex min-h-10 items-center rounded-lg border border-emerald-700 px-3 font-semibold hover:bg-emerald-900">
              {order.tableBill.open ? "Agregar más productos" : "Volver al menú"}
            </a>
            {order.tableBill.open && order.tableBill.canRequest && !order.tableBill.requested && (
              <button type="button" onClick={() => void askForBill()} disabled={requestingBill} className="min-h-10 rounded-lg bg-emerald-400 px-3 font-semibold text-slate-950 disabled:opacity-50">
                {requestingBill ? "Enviando…" : "Pedir la cuenta"}
              </button>
            )}
          </div>
          {order.tableBill.open && order.tableBill.requested && <p role="status" className="text-emerald-200">El personal recibió tu solicitud de cuenta.</p>}
          {billError && <p role="alert" className="text-rose-200">{billError}</p>}
        </section>}

        {/* Wompi quick pay CTA if still pending */}
        {order.status === "pending" && order.wompiCheckoutUrl && (
          <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-semibold text-emerald-300">Pago en línea pendiente</div>
              <div className="text-slate-300">
                Paga con Nequi, Bancolombia, PSE o tarjeta por {formatMoney(order.total, order.currency)}
              </div>
            </div>
            <a
              href={order.wompiCheckoutUrl}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              <CreditCard className="w-4 h-4" />
              Pagar con Wompi
            </a>
          </div>
        )}

        {/* Stepper */}
        <section aria-label="Estado del pedido" className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-3 sm:space-y-4 sm:p-5">
          {order.status === "cancelled" ? (
            <div className="text-center py-4 text-rose-400 font-semibold text-sm">
              ❌ Este pedido fue cancelado.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {steps.map((st, idx) => {
                const stepNum = idx + 1;
                const active = currentStep >= stepNum;
                const isCurrent = currentStep === stepNum;
                const Icon = st.icon;
                return (
                  <div
                    key={st.key}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition sm:flex-col sm:gap-1.5 sm:p-3 sm:text-center ${
                      isCurrent
                        ? "bg-emerald-500/15 border-emerald-400 text-white"
                        : active
                        ? "bg-slate-950 border-emerald-500/40 text-emerald-300"
                        : "bg-slate-950 border-slate-800 text-slate-500"
                    }`}
                  >
                    <Icon className="size-5 shrink-0" />
                    <div className="min-w-0 text-xs font-medium leading-tight [overflow-wrap:anywhere]">{st.label}</div>
                  </div>
                );
              })}
            </div>
          )}

          {order.status === "pending" && (
            <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              {order.registeredTable ? "El negocio recibió tu pedido. Te avisará cuando esté listo." : order.paymentMethod === "cash"
                ? `⏳ El negocio recibió tu pedido. ${pickup ? "Paga en efectivo al recogerlo." : local ? "Paga en efectivo en el local." : "Paga en efectivo al recibirlo."}`
                : "⏳ Tu pedido fue recibido y está esperando confirmación de pago o aceptación del local."}
            </div>
          )}

          {order.correction && (
            <CustomerOrderCorrection key={`correction-${order.correction.roundId ?? order.id}`} orderId={order.id} correction={order.correction} status={order.status}
              onCancelled={() => refresh.current?.()} />
          )}

          {order.fulfillmentMode && (
            <OrderReadyAlert key={order.id} orderId={order.id} status={order.status} fulfillment={order.fulfillmentMode}
              onReady={() => refresh.current?.()} />
          )}

          {!local && order.driverName && (
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Truck className="size-4 shrink-0 text-sky-300" />
                <span className="[overflow-wrap:anywhere]">
                  Domiciliario asignado: <strong className="text-white">{order.driverName}</strong>
                </span>
              </div>
              {order.driverPhone && (
                <a
                  href={`tel:${order.driverPhone}`}
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline font-mono"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {order.driverPhone}
                </a>
              )}
            </div>
          )}
        </section>

        {/* Order details */}
        <section className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] sm:p-5">
          <div className="min-w-0 space-y-1.5">
            <h2 className="text-sm font-semibold text-slate-200">Resumen</h2>
            {order.items?.length ? (
              <ul className="space-y-1 text-sm text-white">
                {order.items.map((item) => (
                  <li key={orderItemKey(item)} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                    <div className="[overflow-wrap:anywhere]">
                      {item.quantity} × {item.name}
                      {item.options?.length ? <p className="text-xs text-slate-300">{orderItemOptions(item)}</p> : null}
                    </div>
                    <span className="whitespace-nowrap text-right tabular-nums">{formatMoney(itemSubtotal([item]), order.currency)}</span>
                  </li>
                ))}
              </ul>
            ) : <div className="text-sm font-semibold text-white [overflow-wrap:anywhere]">{order.productName}</div>}
            <div className="text-slate-300">
              Subtotal: {formatMoney(order.subtotal, order.currency)}
              {order.shipping > 0 ? ` · Envío: ${formatMoney(order.shipping, order.currency)}` : ""}
            </div>
            <div className="text-emerald-400 font-bold text-sm">
              Total: {formatMoney(order.total, order.currency)}
            </div>
            {order.paymentMethod && (
              <div className="text-slate-300">
                {paymentMethodLabel(order.paymentMethod, order.transferProvider, order.fulfillmentMode)}
                {order.paymentMethod === "cash" && order.status !== "cancelled" &&
                  (order.paidAt ? " · Pagado" : " · Pendiente de cobro")}
              </div>
            )}
            {order.registeredTable && order.status !== "cancelled" && (
              <div className="text-slate-300">{order.paidAt ? "Pago registrado" : "Pendiente de cobro en el local"}</div>
            )}
          </div>

          {local ? (
            <div className="min-w-0 space-y-1 border-t border-slate-800 pt-3 [overflow-wrap:anywhere] sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="flex items-center gap-1 text-slate-400">
                <Utensils className="h-3.5 w-3.5 text-emerald-400" />
                {orderFulfillmentLabels[pickup ? "pickup" : "dine_in"]}
                {!pickup ? ` · ${order.tableName || "Sin mesa"}` : ""}
              </div>
              <p className="font-medium text-slate-200">{order.businessName}</p>
              {order.storeAddress && <p className="text-slate-300">{order.storeAddress}</p>}
            </div>
          ) : (
            <div className="min-w-0 space-y-1 border-t border-slate-800 pt-3 [overflow-wrap:anywhere] sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="text-slate-400 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                Dirección de entrega
              </div>
              <div className="text-slate-200 font-medium">
                {order.ciudad} · {order.direccion}
              </div>
              {order.distanceKm && (
                <div className="text-emerald-300">
                  📏 Distancia: {order.distanceKm} km
                  {order.durationMin ? ` · ⏱️ Trayecto ~${order.durationMin} min` : ""}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Map */}
        {!local && order.customerLat != null && order.customerLng != null && (
          <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <OsmDeliveryMap
              storeLat={order.storeLat}
              storeLng={order.storeLng}
              storeName={order.businessName}
              customerLat={order.customerLat}
              customerLng={order.customerLng}
              customerName={order.customerFirstName}
              customerAddress={`${order.ciudad} ${order.direccion}`}
              heightClass="h-72"
            />
          </section>
        )}
      </div>
    </main>
  );
}
