"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { formatMoney } from "@/lib/currency";
import { itemSubtotal, type OrderItem } from "@/lib/order-items";
import { orderFulfillmentLabels, type OrderFulfillment } from "@/lib/order-fulfillment";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import { CheckCircle2, Clock, CreditCard, MapPin, Package, Phone, Truck, Utensils, UtensilsCrossed } from "lucide-react";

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

function getStepIndex(status: TrackOrder["status"]): number {
  if (status === "pending") return 0;
  if (status === "paid") return 1;
  if (status === "preparing") return 2;
  if (status === "ready" || status === "on_the_way" || status === "shipped") return 3;
  if (status === "delivered") return 4;
  return -1;
}

export default function PublicOrderTrackerPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id || "";
  const [order, setOrder] = useState<TrackOrder | null>(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = () => {
      fetch(`/api/public/pedido/${encodeURIComponent(id)}`)
        .then(async (r) => {
          const data = await r.json();
          if (cancelled) return;
          if (!r.ok) {
            setErrorMsg(data.error || "Pedido no encontrado");
            return;
          }
          setOrder(data.order);
        })
        .catch(() => {
          if (!cancelled) setErrorMsg("Error consultando el estado del pedido");
        });
    };
    load();
    const timer = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id]);

  if (errorMsg) {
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

  const currentStep = getStepIndex(order.status);
  const dineIn = order.fulfillmentMode === "dine_in";
  const steps = dineIn ? LOCAL_STEPS : STEPS;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-2xl mx-auto space-y-4">
        <header className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs uppercase tracking-wider text-emerald-400 font-semibold">
              {dineIn ? "Seguimiento del pedido en el local" : "Seguimiento del pedido"}
            </div>
            <h1 className="text-xl font-bold text-white mt-0.5">
              {order.businessName} · Pedido #{order.shortId}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {order.tableName ? order.tableName : `Hola ${order.customerFirstName}`} · El estado se actualiza automáticamente.
            </p>
          </div>
          <span className="text-xs text-slate-400 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-emerald-400" />
            En línea
          </span>
        </header>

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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400"
            >
              <CreditCard className="w-4 h-4" />
              Pagar con Wompi
            </a>
          </div>
        )}

        {/* Stepper */}
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          {order.status === "cancelled" ? (
            <div className="text-center py-4 text-rose-400 font-semibold text-sm">
              ❌ Este pedido fue cancelado.
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {steps.map((st, idx) => {
                const stepNum = idx + 1;
                const active = currentStep >= stepNum;
                const isCurrent = currentStep === stepNum;
                const Icon = st.icon;
                return (
                  <div
                    key={st.key}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`p-3 rounded-xl border text-center space-y-1.5 transition ${
                      isCurrent
                        ? "bg-emerald-500/15 border-emerald-400 text-white"
                        : active
                        ? "bg-slate-950 border-emerald-500/40 text-emerald-300"
                        : "bg-slate-950 border-slate-800 text-slate-500"
                    }`}
                  >
                    <Icon className="w-5 h-5 mx-auto" />
                    <div className="text-[11px] font-medium leading-tight">{st.label}</div>
                  </div>
                );
              })}
            </div>
          )}

          {order.status === "pending" && (
            <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              {order.tableName ? "El negocio recibió tu pedido. Te avisará cuando esté listo." : order.paymentMethod === "cash"
                ? `⏳ El negocio recibió tu pedido. ${dineIn ? "Paga en efectivo en el local." : "Paga en efectivo al recibirlo."}`
                : "⏳ Tu pedido fue recibido y está esperando confirmación de pago o aceptación del local."}
            </div>
          )}

          {!dineIn && order.driverName && (
            <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-sky-300" />
                <span>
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
        <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5 grid sm:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1">
            <div className="text-slate-400">Resumen</div>
            {order.items?.length ? (
              <ul className="space-y-1 text-sm text-white">
                {order.items.map((item) => (
                  <li key={item.productId} className="flex justify-between gap-2">
                    <span>{item.quantity} × {item.name}</span>
                    <span className="shrink-0">{formatMoney(itemSubtotal([item]), order.currency)}</span>
                  </li>
                ))}
              </ul>
            ) : <div className="text-sm font-semibold text-white">{order.productName}</div>}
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
            {order.tableName && order.status !== "cancelled" && (
              <div className="text-slate-300">{order.paidAt ? "Pago registrado" : "Pendiente de cobro en el local"}</div>
            )}
          </div>

          {dineIn ? (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-slate-400">
                <Utensils className="h-3.5 w-3.5 text-emerald-400" />
                {orderFulfillmentLabels.dine_in}
              </div>
              <p className="font-medium text-slate-200">{order.businessName}</p>
              {order.storeAddress && <p className="text-slate-300">{order.storeAddress}</p>}
            </div>
          ) : (
            <div className="space-y-1">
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
        {!dineIn && order.customerLat != null && order.customerLng != null && (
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
