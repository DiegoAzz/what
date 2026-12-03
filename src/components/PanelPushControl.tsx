"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";

function pushAvailable() {
  return "serviceWorker" in navigator && "Notification" in window && "PushManager" in window;
}

async function registerPanelWorker() {
  await navigator.serviceWorker.register("/panel-sw.js", { scope: "/dashboard" });
  return navigator.serviceWorker.ready;
}

async function saveDevice(businessId: string, action: "status" | "enable" | "disable", subscription: PushSubscription) {
  const response = await fetch("/api/client/avisos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ businessId, action, ...subscription.toJSON() }),
  });
  if (!response.ok) throw new Error("No se pudo actualizar la suscripción.");
  return response.json() as Promise<{ active: boolean }>;
}

function applicationKey(publicKey: string) {
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export default function PanelPushControl({ businessId }: { businessId: string }) {
  const [active, setActive] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    navigator.serviceWorker.register("/panel-sw.js", { scope: "/dashboard" }).then(async () => {
      if (!pushAvailable() || Notification.permission !== "granted") return;
      const registration = await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription();
      if (!current) return;
      const status = await saveDevice(businessId, "status", current);
      if (!cancelled) setActive(status.active);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [businessId]);

  async function toggle() {
    if (!pushAvailable()) {
      setMessage("Este navegador no admite avisos aquí. En iPhone o iPad, agrega el panel a la pantalla de inicio y ábrelo desde allí.");
      return;
    }
    setWorking(true);
    setMessage("");
    try {
      if (!active && await Notification.requestPermission() !== "granted") {
        setMessage("Permite las notificaciones en los ajustes del navegador y vuelve a intentarlo.");
        return;
      }
      const registration = await registerPanelWorker();
      const current = await registration.pushManager.getSubscription();
      if (active) {
        if (current) await saveDevice(businessId, "disable", current);
        setActive(false);
        setMessage("Avisos desactivados para este negocio.");
        return;
      }
      const response = await fetch(`/api/client/avisos?businessId=${encodeURIComponent(businessId)}`);
      if (!response.ok) throw new Error("No se pudo preparar el aviso.");
      const { publicKey } = await response.json();
      const subscription = current ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(publicKey),
      });
      const status = await saveDevice(businessId, "enable", subscription);
      setActive(status.active);
      setMessage("Recibirás avisos de pedidos, solicitudes, mensajes y llamadas del Inbox.");
    } catch {
      setMessage("No se pudieron activar o desactivar los avisos. Inténtalo de nuevo.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" disabled={working} onClick={toggle} className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs hover:bg-slate-800 disabled:opacity-50">
        {active ? <BellOff className="size-4" /> : <Bell className="size-4" />}
        {active ? "Desactivar avisos" : "Activar avisos"}
      </button>
      {message && <p role="status" className="max-w-52 text-xs text-slate-300">{message}</p>}
    </div>
  );
}
