"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AdminSalesDemos from "@/components/AdminSalesDemos";
import BusinessExpirationDialog, { businessExpirationLabel } from "@/components/BusinessExpirationDialog";
import SessionIdentity, { type SessionIdentityDetails } from "@/components/SessionIdentity";
import { CURRENCY_OPTIONS } from "@/lib/currency";
import {
  Building2,
  CalendarDays,
  Plus,
  LogOut,
  CheckCircle2,
  PauseCircle,
  ExternalLink,
  Sliders,
  X,
  Copy,
} from "lucide-react";

interface BusinessItem {
  id: string;
  name: string;
  slug: string;
  owner_email: string;
  owner_name: string;
  phone_number_id: string | null;
  waba_id: string | null;
  access_token: string | null;
  messaging_provider?: "meta" | "twilio";
  twilio_account_sid?: string | null;
  twilio_auth_token?: string | null;
  twilio_whatsapp_from?: string | null;
  plan_name: string;
  subscription_status: "active" | "trial" | "suspended";
  expires_at: string | null;
  expired: boolean;
  enable_digital: boolean;
  enable_physical: boolean;
  enable_appointments: boolean;
  products_count: number;
  orders_count: number;
  services_count?: number;
  appointments_count?: number;
  outbound_messages_count: number;
}

export default function AdminDashboard({
  identity,
  webhookUrl,
  twilioWebhookUrl,
  verifyToken,
}: {
  identity: SessionIdentityDetails;
  webhookUrl: string;
  twilioWebhookUrl: string;
  verifyToken: string;
}) {
  const router = useRouter();
  const [businesses, setBusinesses] = useState<BusinessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showDemos, setShowDemos] = useState(false);
  const [editingBiz, setEditingBiz] = useState<BusinessItem | null>(null);
  const [editingExpiration, setEditingExpiration] = useState<BusinessItem | null>(null);
  const [adaptTemplates, setAdaptTemplates] = useState(true);
  const [toast, setToast] = useState("");

  // Create form
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [planName, setPlanName] = useState("Emprendedor $79.000 COP/mes");
  const [currency, setCurrency] = useState("COP");
  const [expiresDays, setExpiresDays] = useState("30");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [messagingProvider, setMessagingProvider] = useState<"meta" | "twilio">("meta");
  const [twilioAccountSid, setTwilioAccountSid] = useState("");
  const [twilioAuthToken, setTwilioAuthToken] = useState("");
  const [twilioWhatsappFrom, setTwilioWhatsappFrom] = useState("");
  const [enableDigital, setEnableDigital] = useState(false);
  const [enablePhysical, setEnablePhysical] = useState(true);
  const [enableAppointments, setEnableAppointments] = useState(false);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  }

  async function loadBusinesses() {
    const res = await fetch("/api/admin/businesses");
    if (res.ok) {
      const data = await res.json();
      setBusinesses(data.businesses || []);
    }
    setLoading(false);
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/businesses")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setBusinesses(data.businesses || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleLogout() {
    await fetch("/api/auth/session", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/admin/businesses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessName,
        ownerName: ownerName || businessName,
        email,
        password,
        planName,
        currency,
        expiresDays: Number(expiresDays || 30),
        subscriptionStatus: "active",
        phoneNumberId: phoneNumberId || null,
        wabaId: wabaId || null,
        accessToken: accessToken || null,
        messagingProvider,
        twilioAccountSid: twilioAccountSid || null,
        twilioAuthToken: twilioAuthToken || null,
        twilioWhatsappFrom: twilioWhatsappFrom || null,
        enableDigital,
        enablePhysical,
        enableAppointments,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error creando negocio");
      return;
    }
    setShowCreate(false);
    setBusinessName("");
    setOwnerName("");
    setEmail("");
    setPassword("");
    setPhoneNumberId("");
    setWabaId("");
    setAccessToken("");
    setMessagingProvider("meta");
    setTwilioAccountSid("");
    setTwilioAuthToken("");
    setTwilioWhatsappFrom("");
    notify("Cliente creado con productos demo listos");
    loadBusinesses();
  }

  async function toggleStatus(biz: BusinessItem) {
    const next = biz.subscription_status === "suspended" ? "active" : "suspended";
    await fetch("/api/admin/businesses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: biz.id, subscriptionStatus: next }),
    });
    notify(`Negocio ${next === "active" ? "activado" : "suspendido"}`);
    loadBusinesses();
  }

  async function saveMetaEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBiz) return;
    if (
      !editingBiz.enable_physical &&
      !editingBiz.enable_digital &&
      !editingBiz.enable_appointments
    ) {
      notify("Activa al menos un módulo (Físico, Digital o Turnos)");
      return;
    }
    const res = await fetch("/api/admin/businesses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingBiz.id,
        planName: editingBiz.plan_name,
        phoneNumberId: editingBiz.phone_number_id || "",
        wabaId: editingBiz.waba_id || "",
        accessToken: editingBiz.access_token || "",
        messagingProvider: editingBiz.messaging_provider || "meta",
        twilioAccountSid: editingBiz.twilio_account_sid || "",
        twilioAuthToken: editingBiz.twilio_auth_token || "",
        twilioWhatsappFrom: editingBiz.twilio_whatsapp_from || "",
        enableDigital: editingBiz.enable_digital,
        enablePhysical: editingBiz.enable_physical,
        enableAppointments: editingBiz.enable_appointments,
        resetTemplates: adaptTemplates,
      }),
    });
    if (!res.ok) {
      notify("Error actualizando configuración");
      return;
    }
    setEditingBiz(null);
    notify("Configuración del cliente actualizada");
    loadBusinesses();
  }

  const totalOrders = businesses.reduce((acc, b) => acc + (b.orders_count || 0), 0);
  const totalMsgs = businesses.reduce((acc, b) => acc + (b.outbound_messages_count || 0), 0);
  const activeCount = businesses.filter((b) => b.subscription_status === "active" && !b.expired).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-400" />
              <h1 className="text-lg font-bold">Panel Super-Admin · WhatSaaS</h1>
            </div>
            <SessionIdentity {...identity} />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowCreate((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nuevo Cliente
            </button>
            <button type="button" aria-expanded={showDemos} onClick={() => setShowDemos((value) => !value)}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10">
              <Plus className="size-4" aria-hidden="true" /> Crear demo
            </button>
            <button
              onClick={handleLogout}
              className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Salir
            </button>
          </div>
        </header>

        {toast && (
          <div className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {showDemos && <AdminSalesDemos />}
        {editingExpiration && (
          <BusinessExpirationDialog key={editingExpiration.id} business={editingExpiration} onClose={() => setEditingExpiration(null)}
            onSaved={({ expires_at, expired }) => {
              setBusinesses((current) => current.map((b) => b.id === editingExpiration.id ? { ...b, expires_at, expired } : b));
              setEditingExpiration(null);
              notify(`Vencimiento de ${editingExpiration.name} actualizado`);
            }} />
        )}

        {/* Webhook Info Banner for Meta Developers & Twilio */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-200">
              Endpoints Webhook únicos para todos tus clientes (Meta / Twilio)
            </div>
            <div className="text-slate-400 flex flex-wrap items-center gap-3">
              <span>
                Meta URL: <code className="text-emerald-400">{webhookUrl}</code>
              </span>
              <span>
                Verify Token: <code className="text-emerald-400">{verifyToken}</code>
              </span>
            </div>
            <div className="text-slate-400">
              Twilio URL (Sandbox / Sender): <code className="text-sky-400">{twilioWebhookUrl}</code>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => {
                navigator.clipboard.writeText(webhookUrl);
                notify("URL Webhook Meta copiada");
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar Meta
            </button>
            <button
              onClick={() => {
                navigator.clipboard.writeText(twilioWebhookUrl);
                notify("URL Webhook Twilio copiada");
              }}
              className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Copiar Twilio
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Clientes Totales</div>
            <div className="text-2xl font-bold mt-1">{businesses.length}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Suscripciones Activas</div>
            <div className="text-2xl font-bold text-emerald-400 mt-1">{activeCount}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Pedidos Generados</div>
            <div className="text-2xl font-bold mt-1">{totalOrders}</div>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="text-xs text-slate-400">Mensajes Enviados Bot</div>
            <div className="text-2xl font-bold mt-1">{totalMsgs}</div>
          </div>
        </div>

        {/* Create Client Modal / Card */}
        {showCreate && (
          <form
            onSubmit={handleCreate}
            className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold">Dar de alta nuevo negocio cliente</h2>
            <div className="grid md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Nombre del negocio *</label>
                <input
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Ej. Burger Barrio"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Nombre del dueño</label>
                <input
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ej. Carlos Pérez"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Plan vendido</label>
                <input
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Correo de acceso *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="carlos@negocio.com"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Contraseña inicial *</label>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Días de vigencia</label>
                <input
                  type="number"
                  min={1}
                  value={expiresDays}
                  onChange={(e) => setExpiresDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Moneda</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                >
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">
                  Módulos habilitados para este cliente (solo tú como Super-Admin los controlas)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEnablePhysical(true);
                      setEnableDigital(false);
                      setEnableAppointments(false);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    🍔 Solo Físicos/Domicilios
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEnablePhysical(false);
                      setEnableDigital(false);
                      setEnableAppointments(true);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    ✂️ Solo Turnos (Barbería)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEnablePhysical(false);
                      setEnableDigital(true);
                      setEnableAppointments(false);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    💻 Solo Digitales
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEnablePhysical(true);
                      setEnableDigital(true);
                      setEnableAppointments(true);
                    }}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    🚀 Todo
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enablePhysical}
                    onChange={(e) => setEnablePhysical(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span>📦 Productos Físicos / Domicilios</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableDigital}
                    onChange={(e) => setEnableDigital(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span>💻 Productos Digitales (PDF/Links)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableAppointments}
                    onChange={(e) => setEnableAppointments(e.target.checked)}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span>📅 Servicios y Turnos</span>
                </label>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-slate-200">Proveedor WhatsApp:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="create_provider"
                    checked={messagingProvider === "meta"}
                    onChange={() => setMessagingProvider("meta")}
                    className="accent-emerald-500"
                  />
                  <span>Meta Cloud API</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="create_provider"
                    checked={messagingProvider === "twilio"}
                    onChange={() => setMessagingProvider("twilio")}
                    className="accent-sky-500"
                  />
                  <span>Twilio WhatsApp (Sandbox o Producción)</span>
                </label>
              </div>

              {messagingProvider === "twilio" ? (
                <div className="grid md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Twilio Account SID</label>
                    <input
                      value={twilioAccountSid}
                      onChange={(e) => setTwilioAccountSid(e.target.value)}
                      placeholder="AC..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Twilio Auth Token</label>
                    <input
                      value={twilioAuthToken}
                      onChange={(e) => setTwilioAuthToken(e.target.value)}
                      placeholder="Token secreto de Twilio"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Número WhatsApp Twilio (From)</label>
                    <input
                      value={twilioWhatsappFrom}
                      onChange={(e) => setTwilioWhatsappFrom(e.target.value)}
                      placeholder="Ej. +14155238886"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Meta Phone Number ID (opcional)</label>
                    <input
                      value={phoneNumberId}
                      onChange={(e) => setPhoneNumberId(e.target.value)}
                      placeholder="Ej. 458123987123"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Meta WABA ID (opcional)</label>
                    <input
                      value={wabaId}
                      onChange={(e) => setWabaId(e.target.value)}
                      placeholder="WhatsApp Business Account ID"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Meta Access Token (opcional)</label>
                    <input
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder="EAAG..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-2 rounded-lg border border-slate-700 text-xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Crear Cliente
              </button>
            </div>
          </form>
        )}

        {/* Edit Modules & WhatsApp Floating Modal */}
        {editingBiz && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <form
              onSubmit={saveMetaEdit}
              className="w-full max-w-2xl bg-slate-900 border border-emerald-500/40 rounded-2xl p-5 space-y-4 text-xs shadow-2xl my-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-white">
                    Configurar Módulos y WhatsApp · {editingBiz.name}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Activa o desactiva qué servicios puede usar este cliente en su panel y chatbot
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingBiz(null)}
                  className="p-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300 cursor-pointer"
                  title="Cerrar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">Módulos / Servicios activos:</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBiz({
                          ...editingBiz,
                          enable_physical: true,
                          enable_digital: false,
                          enable_appointments: false,
                        })
                      }
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                    >
                      🍔 Solo Físicos
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBiz({
                          ...editingBiz,
                          enable_physical: false,
                          enable_digital: false,
                          enable_appointments: true,
                        })
                      }
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                    >
                      ✂️ Solo Turnos
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBiz({
                          ...editingBiz,
                          enable_physical: false,
                          enable_digital: true,
                          enable_appointments: false,
                        })
                      }
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                    >
                      💻 Solo Digitales
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingBiz({
                          ...editingBiz,
                          enable_physical: true,
                          enable_digital: true,
                          enable_appointments: true,
                        })
                      }
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                    >
                      🚀 Todo
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingBiz.enable_physical)}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, enable_physical: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>📦 Productos Físicos / Domicilios</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingBiz.enable_digital)}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, enable_digital: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>💻 Productos Digitales</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingBiz.enable_appointments)}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, enable_appointments: e.target.checked })
                      }
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>📅 Servicios y Turnos</span>
                  </label>
                </div>
                <label className="flex items-center gap-2 pt-2 border-t border-slate-800/80 text-[11px] text-emerald-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adaptTemplates}
                    onChange={(e) => setAdaptTemplates(e.target.checked)}
                    className="accent-emerald-500 w-3.5 h-3.5"
                  />
                  <span>
                    ✨ Actualizar Bienvenida y Preguntas Frecuentes al cambiar de módulo (si se mantiene igual no toca tus textos)
                  </span>
                </label>
              </div>

            <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-950 border border-slate-800">
              <span className="font-semibold text-slate-200">Proveedor activo:</span>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="edit_provider"
                  checked={(editingBiz.messaging_provider || "meta") === "meta"}
                  onChange={() => setEditingBiz({ ...editingBiz, messaging_provider: "meta" })}
                  className="accent-emerald-500"
                />
                <span>Meta Cloud API</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="edit_provider"
                  checked={editingBiz.messaging_provider === "twilio"}
                  onChange={() => setEditingBiz({ ...editingBiz, messaging_provider: "twilio" })}
                  className="accent-sky-500"
                />
                <span>Twilio WhatsApp (Sandbox / Producción)</span>
              </label>
            </div>

            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Plan</label>
                <input
                  value={editingBiz.plan_name}
                  onChange={(e) => setEditingBiz({ ...editingBiz, plan_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>

              {editingBiz.messaging_provider === "twilio" ? (
                <>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Número WhatsApp Twilio (Ej. +14155238886)
                    </label>
                    <input
                      value={editingBiz.twilio_whatsapp_from || ""}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, twilio_whatsapp_from: e.target.value })
                      }
                      placeholder="+14155238886"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Twilio Account SID</label>
                    <input
                      value={editingBiz.twilio_account_sid || ""}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, twilio_account_sid: e.target.value })
                      }
                      placeholder="AC..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Twilio Auth Token</label>
                    <input
                      value={editingBiz.twilio_auth_token || ""}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, twilio_auth_token: e.target.value })
                      }
                      placeholder="Auth Token de Twilio"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-slate-400 mb-1">Phone Number ID</label>
                    <input
                      value={editingBiz.phone_number_id || ""}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, phone_number_id: e.target.value })
                      }
                      placeholder="ID numérico de Meta"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">WABA ID</label>
                    <input
                      value={editingBiz.waba_id || ""}
                      onChange={(e) => setEditingBiz({ ...editingBiz, waba_id: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Permanent Access Token</label>
                    <input
                      value={editingBiz.access_token || ""}
                      onChange={(e) =>
                        setEditingBiz({ ...editingBiz, access_token: e.target.value })
                      }
                      placeholder="Token de usuario del sistema Meta"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBiz(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
              >
                Cerrar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
              >
                Guardar Módulos y Conexión
              </button>
            </div>
          </form>
          </div>
        )}

        {/* Businesses Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 text-sm font-semibold">
            Negocios registrados
          </div>
          {loading ? (
            <div className="p-6 text-xs text-slate-400">Cargando clientes...</div>
          ) : businesses.length === 0 ? (
            <div className="p-6 text-xs text-slate-400">
              Aún no hay negocios creados. Haz clic en <strong>+ Nuevo Cliente</strong> para vender tu primer chatbot.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">Negocio / Dueño</th>
                    <th className="p-3">Plan / Estado</th>
                    <th className="p-3">WhatsApp API</th>
                    <th className="p-3">Métricas</th>
                    <th className="p-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {businesses.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-800/30">
                      <td className="p-3">
                        <div className="font-semibold text-white">{b.name}</div>
                        <div className="text-slate-400">{b.owner_email}</div>
                        <button
                          type="button"
                          onClick={() => setEditingBiz({ ...b })}
                          className="flex flex-wrap items-center gap-1 mt-1.5 cursor-pointer group"
                          title="Clic para activar/desactivar Físico, Digital o Turnos"
                        >
                          {b.enable_physical && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">Físico</span>
                          )}
                          {b.enable_digital && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">Digital</span>
                          )}
                          {b.enable_appointments && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300">Turnos</span>
                          )}
                          <span className="px-1.5 py-0.5 rounded border border-slate-700 text-slate-400 group-hover:text-white group-hover:border-slate-500 text-[10px]">
                            Editar módulos ✎
                          </span>
                        </button>
                      </td>
                      <td className="p-3">
                        <div>{b.plan_name}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full font-medium ${
                              b.subscription_status === "suspended" || b.expired
                                ? "bg-red-500/15 text-red-400"
                                : b.subscription_status === "active"
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {b.expired && b.subscription_status !== "suspended" ? "Vencido" : b.subscription_status}
                          </span>
                          {b.expires_at && (
                            <span className="text-slate-400">
                              {b.expired ? "Venció" : "Vence"} {businessExpirationLabel.format(new Date(b.expires_at))}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3">
                        {b.messaging_provider === "twilio" ? (
                          b.twilio_account_sid && b.twilio_auth_token && b.twilio_whatsapp_from ? (
                            <span className="text-sky-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Twilio ({b.twilio_whatsapp_from})
                            </span>
                          ) : (
                            <span className="text-amber-300">Twilio pendiente credenciales</span>
                          )
                        ) : b.phone_number_id && b.access_token ? (
                          <span className="text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Meta ({b.phone_number_id})
                          </span>
                        ) : (
                          <span className="text-amber-300">Pendiente credenciales</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-300">
                        {(b.enable_physical || b.enable_digital || b.products_count > 0) && (
                          <div>
                            {b.products_count} productos · {b.orders_count} pedidos
                          </div>
                        )}
                        {(b.enable_appointments || (b.services_count || 0) > 0) && (
                          <div className="text-purple-300">
                            {b.services_count || 0} servicios · {b.appointments_count || 0} turnos
                          </div>
                        )}
                        <div className="text-slate-400">{b.outbound_messages_count} msgs</div>
                      </td>
                      <td className="p-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditingExpiration(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                          aria-label={`Editar vencimiento de ${b.name}`}
                          aria-haspopup="dialog"
                        >
                          <CalendarDays className="size-3.5" aria-hidden="true" />
                          Vencimiento
                        </button>
                        <button
                          onClick={() => setEditingBiz({ ...b })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          Módulos / WhatsApp
                        </button>
                        <button
                          onClick={() => toggleStatus(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          {b.subscription_status === "suspended" ? "Activar" : "Suspender"}
                        </button>
                        <Link
                          href={`/dashboard?businessId=${b.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25"
                        >
                          Panel
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
