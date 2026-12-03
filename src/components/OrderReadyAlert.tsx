"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, CheckCircle2 } from "lucide-react";
import { applicationKey, pushAvailable } from "@/lib/browser-push";
import type { OrderFulfillment } from "@/lib/order-fulfillment";
import { awaitingOrderReady, orderReadyNotice } from "@/lib/order-ready";

type Alarm = { context: AudioContext; output: GainNode };

async function registerWorker() {
  await navigator.serviceWorker.register("/pedido-sw.js", { scope: "/pedido/" });
  return navigator.serviceWorker.ready;
}

async function updateSubscription(orderId: string, action: "enable" | "disable" | "status", subscription: PushSubscription) {
  const response = await fetch(`/api/public/pedido/${orderId}/avisos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...subscription.toJSON() }),
  });
  const state = await response.json();
  if (!response.ok) throw new Error(state.error || "No se pudo guardar el aviso.");
  return state as { ready?: boolean; active: boolean };
}

function openAlarm() {
  const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return null;
  const context = new Audio();
  const output = context.createGain();
  output.gain.value = 0.34;
  output.connect(context.destination);
  return { context, output };
}

function ring(alarm: Alarm) {
  const { context, output } = alarm;
  for (const pause of [0, 1.15, 2.3]) {
    for (const [index, note] of [740, 988, 1175].entries()) {
      const time = context.currentTime + pause + index * 0.145;
      const tone = context.createOscillator();
      const fade = context.createGain();
      tone.type = "triangle";
      tone.frequency.value = note;
      fade.gain.setValueAtTime(0.001, time);
      fade.gain.exponentialRampToValueAtTime(0.8, time + 0.02);
      fade.gain.exponentialRampToValueAtTime(0.001, time + 0.22);
      tone.connect(fade);
      fade.connect(output);
      tone.onended = () => { tone.disconnect(); fade.disconnect(); };
      tone.start(time);
      tone.stop(time + 0.22);
    }
  }
}

function needsIOSInstall() {
  const device = navigator as Navigator & { standalone?: boolean };
  const ios = /iPhone|iPad|iPod/.test(device.userAgent) ||
    (device.platform === "MacIntel" && device.maxTouchPoints > 1);
  return ios && !device.standalone && !window.matchMedia("(display-mode: standalone)").matches;
}

export default function OrderReadyAlert({ orderId, status, fulfillment, onReady }: {
  orderId: string;
  status: string;
  fulfillment: OrderFulfillment;
  onReady: () => void;
}) {
  const alarm = useRef<Alarm | null>(null);
  const ringPlayed = useRef(false);
  const [armed, setArmed] = useState(false);
  const [active, setActive] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const waiting = awaitingOrderReady(status);

  useEffect(() => {
    if (!waiting || !("serviceWorker" in navigator)) return;
    let current = true;
    void registerWorker().then(async (worker) => {
      if (!pushAvailable() || Notification.permission !== "granted") return;
      const subscription = await worker.pushManager.getSubscription();
      if (!subscription || !current) return;
      const state = await updateSubscription(orderId, "status", subscription);
      if (current) setActive(state.active);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [orderId, waiting]);

  useEffect(() => {
    if (status !== "ready" || !armed) return;
    let current = true;
    const playWhenVisible = () => {
      const audio = alarm.current;
      if (!audio || ringPlayed.current || document.hidden) return;
      void audio.context.resume().then(() => {
        if (current && !document.hidden && !ringPlayed.current && audio === alarm.current) {
          ringPlayed.current = true;
          ring(audio);
        }
      }).catch(() => undefined);
    };
    playWhenVisible();
    document.addEventListener("visibilitychange", playWhenVisible);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", playWhenVisible);
      if (alarm.current) alarm.current.output.gain.value = 0;
    };
  }, [status, armed]);

  useEffect(() => () => {
    if (alarm.current) void alarm.current.context.close().catch(() => undefined);
  }, []);

  function silence() {
    if (alarm.current) alarm.current.output.gain.value = 0;
    setArmed(false);
  }

  async function toggle() {
    setWorking(true);
    setMessage("");
    try {
      if (active || armed) {
        if (active && pushAvailable()) {
          const worker = await registerWorker();
          const subscription = await worker.pushManager.getSubscription();
          if (subscription) await updateSubscription(orderId, "disable", subscription);
        }
        setActive(false);
        silence();
        return;
      }

      try {
        alarm.current ??= openAlarm();
        if (alarm.current) {
          alarm.current.output.gain.value = 0.34;
          void alarm.current.context.resume().catch(() => undefined);
          setArmed(true);
        }
      } catch {
        // El aviso del sistema también funciona si el navegador bloquea el audio de la página.
      }

      if (needsIOSInstall()) {
        setMessage("Para recibir el aviso con el iPhone bloqueado, abre esta página en Safari y elige Compartir → Agregar a pantalla de inicio. Abre el icono Mi pedido y activa el aviso allí.");
        return;
      }
      if (!pushAvailable()) {
        setMessage("Este navegador solo permite el timbre mientras el seguimiento esté visible.");
        return;
      }
      if (await Notification.requestPermission() !== "granted") {
        setMessage("Permite las notificaciones en los ajustes del navegador para recibir el aviso con la pantalla bloqueada.");
        return;
      }
      const worker = await registerWorker();
      const response = await fetch(`/api/public/pedido/${orderId}/avisos`);
      if (!response.ok) throw new Error("No se pudo preparar el aviso.");
      const { publicKey, ready } = await response.json();
      if (!publicKey) {
        if (ready) onReady();
        return;
      }
      const subscription = await worker.pushManager.getSubscription() ?? await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(publicKey),
      });
      const state = await updateSubscription(orderId, "enable", subscription);
      if (state.ready) onReady();
      setActive(state.active);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo actualizar el aviso. Intenta de nuevo.");
    } finally {
      setWorking(false);
    }
  }

  if (status === "ready") {
    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/70 bg-emerald-950 px-3 py-3 text-emerald-100">
        <div className="flex min-w-0 items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-300" aria-hidden="true" />
          <div>
            <p className="text-base font-bold">¡Tu pedido está listo!</p>
            <p className="mt-0.5 text-sm">{orderReadyNotice(fulfillment)}</p>
          </div>
        </div>
        {armed && <button type="button" onClick={silence} className="min-h-10 rounded-lg border border-emerald-700 px-3 text-sm font-semibold">Silenciar timbre</button>}
      </div>
    );
  }
  if (!waiting) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-950 px-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Aviso de pedido listo</p>
        <p role="status" className="mt-0.5 text-xs leading-relaxed text-slate-300">
          {message || (active ? "Activado en este celular." : "Actívalo para que el celular te avise cuando el pedido esté listo.")}
        </p>
      </div>
      <button type="button" onClick={() => void toggle()} disabled={working}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/50 px-3 text-sm font-semibold text-emerald-200 hover:bg-emerald-950 disabled:opacity-50">
        {active || armed ? <BellOff className="size-4" aria-hidden="true" /> : <Bell className="size-4" aria-hidden="true" />}
        {working ? "Guardando…" : active || armed ? "Desactivar aviso" : "Activar aviso"}
      </button>
    </div>
  );
}
