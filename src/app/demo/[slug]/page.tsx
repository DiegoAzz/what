"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  FileText,
  MapPin,
  MessageCircle,
  RefreshCw,
  Send,
  Ticket,
  UserCheck,
} from "lucide-react";

interface PublicBiz {
  id: string;
  name: string;
  slug: string;
  currency: string;
  enable_digital: boolean;
  enable_physical: boolean;
  enable_appointments: boolean;
  shipping_mode: string;
  store_lat: number | null;
  store_lng: number | null;
}

interface SimReply {
  text: string;
  imageUrl?: string;
  documentUrl?: string;
  documentFilename?: string;
  buttons?: Array<{ id: string; title: string }>;
  list?: {
    buttonLabel: string;
    sectionTitle: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  };
}

interface ChatMsg {
  from: "user" | "bot";
  text: string;
  createdAt?: string;
  imageUrl?: string;
  documentUrl?: string;
  documentFilename?: string;
  buttons?: SimReply["buttons"];
  list?: SimReply["list"];
}

function formatBogotaTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("es-CO", {
    timeZone: "America/Bogota",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function makeRandomPhone(): string {
  const rnd = Math.floor(1000000 + Math.random() * 9000000);
  return `57399${rnd}`;
}

export default function PublicDemoChatPage() {
  const { slug } = useParams<{ slug: string }>();
  const [biz, setBiz] = useState<PublicBiz | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [visitorPhone, setVisitorPhone] = useState("");
  const [visitorName, setVisitorName] = useState("Visitante Demo");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [step, setStep] = useState("INICIO");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [drawer, setDrawer] = useState<SimReply["list"] | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/public/demo/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setErrorMsg(data.error || "No se pudo cargar la demo");
          return;
        }
        setBiz(data.business);

        const storageKeyPhone = `wa_demo_phone_${slug}`;
        const storageKeyName = `wa_demo_name_${slug}`;
        let savedPhone = window.localStorage.getItem(storageKeyPhone) || "";
        if (!savedPhone) {
          savedPhone = makeRandomPhone();
          window.localStorage.setItem(storageKeyPhone, savedPhone);
        }
        const savedName = window.localStorage.getItem(storageKeyName) || "Visitante Demo";
        setVisitorPhone(savedPhone);
        setVisitorName(savedName);
      })
      .catch(() => {
        if (active) setErrorMsg("Error de conexión al cargar la demo");
      });
    return () => {
      active = false;
    };
  }, [slug]);

  function updateVisitorName(name: string) {
    setVisitorName(name);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`wa_demo_name_${slug}`, name);
    }
  }

  function rotateVisitor() {
    const nextPhone = makeRandomPhone();
    setVisitorPhone(nextPhone);
    setMessages([]);
    setStep("INICIO");
    setDrawer(null);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`wa_demo_phone_${slug}`, nextPhone);
    }
  }

  async function sendDemo(payload: {
    textBody?: string;
    interactiveId?: string;
    label?: string;
    location?: { lat: number; lng: number; address?: string };
    resetSession?: boolean;
  }) {
    if (!visitorPhone || sending || typing) return;
    const userLabel = payload.label || payload.textBody || payload.interactiveId || "";
    const nowIso = new Date().toISOString();
    if (userLabel) {
      setMessages((prev) => [...prev, { from: "user", text: userLabel, createdAt: nowIso }]);
    }
    setSending(true);
    try {
      const resPromise = fetch(`/api/public/demo/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromPhone: visitorPhone,
          contactName: visitorName,
          textBody: payload.textBody,
          interactiveId: payload.interactiveId,
          location: payload.location,
          resetSession: Boolean(payload.resetSession),
        }),
      });
      await new Promise((r) => setTimeout(r, 250));
      setTyping(true);
      const res = await resPromise;
      const data = await res.json();
      if (!res.ok) {
        const replyIso = new Date().toISOString();
        setMessages((prev) => [
          ...prev,
          { from: "bot", text: `⚠️ ${data.error || "Error al procesar el mensaje"}`, createdAt: replyIso },
        ]);
        return;
      }
      const replies: SimReply[] = data.replies || [];
      if (data.currentStep) setStep(data.currentStep);
      const notice: ChatMsg[] =
        replies.length === 0 && data.ignoredReason
          ? [
              {
                from: "bot",
                text: `⏸️ ${data.ignoredReason}. Un asesor responderá pronto o escribe "hola" / "menu" para reiniciar al bot.`,
              },
            ]
          : [];
      const toDeliver: ChatMsg[] = [
        ...replies.map((r) => ({
          from: "bot" as const,
          text: r.text,
          imageUrl: r.imageUrl,
          documentUrl: r.documentUrl,
          documentFilename: r.documentFilename,
          buttons: r.buttons,
          list: r.list,
        })),
        ...notice,
      ];
      for (const item of toDeliver) {
        const delayMs = Math.min(2200, Math.max(1050, 750 + item.text.length * 6));
        await new Promise((r) => setTimeout(r, delayMs));
        setMessages((prev) => [...prev, { ...item, createdAt: new Date().toISOString() }]);
      }
    } finally {
      setTyping(false);
      setSending(false);
    }
  }

  function sendBrowserGps() {
    if (!biz) return;
    const fallbackLat = Number(((biz.store_lat ?? 6.2442) + 0.015).toFixed(6));
    const fallbackLng = Number(((biz.store_lng ?? -75.5812) + 0.014).toFixed(6));
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          sendDemo({
            label: "📍 Ubicación GPS real enviada",
            location: {
              lat: Number(pos.coords.latitude.toFixed(6)),
              lng: Number(pos.coords.longitude.toFixed(6)),
              address: "Ubicación GPS actual",
            },
          });
        },
        () => {
          sendDemo({
            label: "📍 Ubicación GPS simulada enviada",
            location: {
              lat: fallbackLat,
              lng: fallbackLng,
              address: "Cra 43A #14-50 (Ubicación simulada)",
            },
          });
        },
        { timeout: 4000 }
      );
    } else {
      sendDemo({
        label: "📍 Ubicación GPS simulada enviada",
        location: {
          lat: fallbackLat,
          lng: fallbackLng,
          address: "Cra 43A #14-50 (Ubicación simulada)",
        },
      });
    }
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-2">
          <h1 className="text-lg font-bold text-rose-400">Demo no disponible</h1>
          <p className="text-sm text-slate-400">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!biz) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center text-sm">
        Cargando chatbot de demostración...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-3 sm:p-6">
      <div className="max-w-lg w-full space-y-3">
        {/* Identity / Controls bar */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-sm text-white">{biz.name}</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-mono">
                Demo Pública
              </span>
            </div>
            <div className="flex items-center gap-2">
              {biz.enable_appointments && (
                <Link
                  href={`/turnos/${biz.slug}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/10"
                >
                  <Ticket className="w-3.5 h-3.5" />
                  Pantalla Turnos
                </Link>
              )}
              <button
                type="button"
                onClick={rotateVisitor}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                title="Genera un número de teléfono nuevo para simular otro cliente"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Otro cliente
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-800">
            <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-400">Tu nombre:</span>
            <input
              value={visitorName}
              onChange={(e) => updateVisitorName(e.target.value)}
              className="flex-1 min-w-[120px] px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              placeholder="Ej. María Pérez"
            />
            <span className="text-slate-500 font-mono">Tel: {visitorPhone || "..."}</span>
          </div>
        </div>

        {/* WhatsApp Simulator Phone */}
        <div className="relative bg-slate-900 border-2 border-slate-800 rounded-3xl h-[600px] flex flex-col overflow-hidden shadow-2xl">
          <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between text-xs">
            <div>
              <div className="font-semibold text-white">{biz.name}</div>
              <div className="text-[11px] text-emerald-400">
                {typing || sending ? "escribiendo..." : "Bot activo · En línea"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-[11px] text-slate-300">
                {step}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  sendDemo({ textBody: "Buenas", resetSession: true });
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
              >
                ▶ Iniciar
              </button>
            </div>
          </div>

          <div className="flex-1 p-3 space-y-2.5 overflow-y-auto">
            {messages.length === 0 && (
              <div className="text-center text-xs text-slate-400 mt-14 px-4 space-y-3">
                <p>
                  Estás probando el chatbot de <strong>{biz.name}</strong> como cliente externo (
                  <span className="font-mono text-emerald-400">{visitorPhone}</span>).
                </p>
                <p>
                  Todo lo que pidas o reserves aquí aparecerá en tiempo real en el panel del negocio
                  y puedes abrir otra pestaña o pulsar <strong>Otro cliente</strong> para simular
                  varios clientes al mismo tiempo.
                </p>
                <button
                  type="button"
                  onClick={() => sendDemo({ textBody: "Hola", resetSession: true })}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                >
                  ▶ Enviar &ldquo;Hola&rdquo; para comenzar
                </button>
              </div>
            )}

            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.from === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl text-xs overflow-hidden ${
                    m.from === "user"
                      ? "bg-emerald-600 text-white px-3 py-2"
                      : "bg-slate-800 text-slate-100 border border-slate-700"
                  }`}
                >
                  {m.imageUrl && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={m.imageUrl}
                      alt="Producto"
                      className="w-full max-h-48 object-cover border-b border-slate-700"
                    />
                  )}
                  {m.documentUrl && (
                    <a
                      href={m.documentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="m-2 p-2 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-between gap-2 text-emerald-300 hover:underline"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{m.documentFilename || "archivo.pdf"}</span>
                      </span>
                      <span className="shrink-0">Abrir PDF</span>
                    </a>
                  )}
                  <div className={m.from === "bot" ? "p-3 whitespace-pre-wrap" : "whitespace-pre-wrap"}>
                    {m.text}
                    {m.createdAt && (
                      <div className="text-[10px] opacity-65 text-right mt-1">
                        {formatBogotaTime(m.createdAt)}
                      </div>
                    )}
                  </div>
                  {m.buttons && m.buttons.length > 0 && (
                    <div className="border-t border-slate-700 divide-y divide-slate-700">
                      {m.buttons.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => sendDemo({ interactiveId: b.id, label: b.title })}
                          className="w-full py-2 px-3 text-emerald-400 hover:bg-slate-700/60 font-medium cursor-pointer"
                        >
                          {b.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.list && (
                    <button
                      type="button"
                      onClick={() => setDrawer(m.list!)}
                      className="w-full py-2 px-3 border-t border-slate-700 text-emerald-400 hover:bg-slate-700/60 font-medium cursor-pointer"
                    >
                      ☰ {m.list.buttonLabel}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {typing && (
              <div className="flex justify-start">
                <div className="bg-slate-800 border border-slate-700 rounded-2xl px-3.5 py-2.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.3s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.15s]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" />
                </div>
              </div>
            )}
          </div>

          {(step === "CHECKOUT_DIRECCION" || step === "CHECKOUT_CIUDAD") && (
            <div className="px-3 py-1.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-400">¿Envío a domicilio?</span>
              <button
                type="button"
                onClick={sendBrowserGps}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                Enviar Ubicación GPS
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!input.trim()) return;
              const t = input;
              setInput("");
              sendDemo({ textBody: t });
            }}
            className="p-2.5 bg-slate-950 border-t border-slate-800 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe tu mensaje ('hola', cédula, dirección...)..."
              className="flex-1 px-3 py-2 rounded-full bg-slate-900 border border-slate-700 text-xs"
            />
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar
            </button>
          </form>

          {drawer && (
            <div className="absolute inset-0 bg-black/60 flex items-end z-10">
              <div className="w-full bg-slate-900 border-t border-slate-700 rounded-t-2xl p-3 space-y-2 max-h-[70%] overflow-y-auto">
                <div className="flex justify-between items-center text-xs font-semibold">
                  <span>{drawer.sectionTitle}</span>
                  <button
                    type="button"
                    onClick={() => setDrawer(null)}
                    className="text-slate-400 cursor-pointer"
                  >
                    Cerrar
                  </button>
                </div>
                {drawer.rows.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setDrawer(null);
                      sendDemo({ interactiveId: r.id, label: r.title });
                    }}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500 text-xs cursor-pointer"
                  >
                    <div className="font-semibold text-white">{r.title}</div>
                    {r.description && <div className="text-slate-400">{r.description}</div>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
