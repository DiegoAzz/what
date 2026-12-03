"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, Eye, MessageCircle, Paperclip, RotateCcw, Send, ShoppingBag, Smile, Volume2, VolumeX, X } from "lucide-react";
import { useChatSounds } from "@/lib/chat-sounds";
import { formatMoney } from "@/lib/currency";
import { orderProductNames, type OrderItem } from "@/lib/order-items";
import type { ProductOption } from "@/lib/product-options";
import { reviewAction, type CheckoutReview } from "@/lib/order-review";
import { changeChatHandoff } from "@/lib/chat-media-types";
import ChatCallControl from "@/components/ChatCallControl";
import { ChatVoiceNote, VoiceNoteComposer } from "@/components/ChatVoiceNote";
import OrderReviewDialog from "@/components/OrderReviewDialog";
import InvoicePreviewDialog from "@/components/InvoicePreviewDialog";
import ProductOrderPicker from "@/components/ProductOrderPicker";
import { orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import type { StorefrontMessageUi } from "@/lib/storefront-channel";

type ChatMessage = {
  id: string;
  sender: "customer" | "bot" | "human";
  content: string;
  created_at: string;
  ui_payload: StorefrontMessageUi | null;
  msg_type: string;
};

type ChatOrder = {
  id: string;
  items: OrderItem[];
  product_name: string;
  total: string;
  status: string;
  payment_method: PaymentMethod | null;
  fulfillment_mode: OrderFulfillment | null;
  transfer_provider: TransferProvider | null;
  paid_at: string | null;
};
type ChatState = {
  account: { name: string; email: string } | null;
  messages: ChatMessage[];
  orders: ChatOrder[];
  orderHistory: { page: number; pages: number };
  orderReview?: CheckoutReview | null;
  selectedProduct?: { id: string; price: string; available: number; options: ProductOption[] } | null;
  actions: string[];
  step: string;
  paused: boolean;
  advisorWaiting: boolean;
  advisorReady: boolean;
};
type AccountMode = "register" | "login" | "recover";
type InstallPrompt = Event & { prompt: () => Promise<unknown> };
const orderLabels: Record<string, string> = {
  pending: "Pendiente de pago", paid: "Pagado", preparing: "En preparación", ready: "Listo en el local", on_the_way: "En camino",
  shipped: "Enviado", delivered: "Entregado", cancelled: "Cancelado",
};
const emojis = [
  ["😀", "Sonrisa"], ["😂", "Risa"], ["😊", "Sonrisa amable"], ["😍", "Carita enamorada"],
  ["👍", "Pulgar arriba"], ["🙌", "Celebración"], ["🙏", "Gracias"], ["❤️", "Corazón"],
  ["👋", "Saludo"], ["🤔", "Pensando"], ["😋", "Delicioso"], ["✅", "Confirmado"],
  ["🌭", "Perro caliente"], ["🍔", "Hamburguesa"], ["🍟", "Papas fritas"], ["🥤", "Bebida"],
] as const;

function MessageText({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s*]+|\*[^*\n]+\*)/g).map((part, index) => {
    if (/^https?:\/\//.test(part)) return <a key={index} href={part} target="_blank" rel="noreferrer" className="underline decoration-current/40">{part}</a>;
    if (part.startsWith("*") && part.endsWith("*")) return <strong key={index}>{part.slice(1, -1)}</strong>;
    return part;
  });
}

export default function Storefront({ slug, name, currency, demo, reservationsEnabled }: {
  slug: string; name: string; currency: string; demo?: boolean; reservationsEnabled?: boolean;
}) {
  const api = `/api/tienda/${encodeURIComponent(slug)}`;
  const media = `${api}/media`;
  const [chat, setChat] = useState<ChatState | null>(null);
  const mediaIdentity = `${slug}:${chat?.account?.email ?? "guest"}`;
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [dismissedReview, setDismissedReview] = useState("");
  const [observations, setObservations] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changingHandoff, setChangingHandoff] = useState(false);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<"chat" | "orders">("chat");
  const [ordersPage, setOrdersPage] = useState(1);
  const conversationUrl = `${api}?ordersPage=${ordersPage}`;
  const history = chat?.orderHistory;
  const orderReview = chat?.orderReview;
  const loadingOrders = Boolean(history && ordersPage !== history.page);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [installHelp, setInstallHelp] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [accountMode, setAccountMode] = useState<AccountMode | null>(null);
  const [accountError, setAccountError] = useState("");
  const [accountNotice, setAccountNotice] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);
  const checkoutAfterAccess = useRef<{ action?: string } | null>(null);
  const accountForm = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const sendRevision = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLInputElement>(null);
  const previousMessages = useRef<Set<string> | null>(null);
  const { enabled: soundsEnabled, toggle: toggleSounds, unlock: unlockSounds, play: playSound } = useChatSounds();

  useEffect(() => {
    if (accountMode) accountForm.current?.querySelector("input")?.focus();
  }, [accountMode]);

  function showAccount(mode: AccountMode, notice = "") {
    setAccountError("");
    setAccountNotice(notice);
    setAccountMode(mode);
  }

  const showChat = useCallback((next: ChatState, source: "poll" | "send" | "history") => {
    const previous = previousMessages.current;
    previousMessages.current = new Set(next.messages.map(({ id }) => id));
    setChat(next);
    setOrdersPage(next.orderHistory?.page ?? 1);
    if (next.account) setAccountMode(null);
    if (next.step === "INICIO" || next.step === "ESPERANDO_PAGO") setObservations(null);
    if (source === "history") return;
    if (source === "send") playSound("sent");
    if (previous && next.messages.some(({ id, sender }) => sender !== "customer" && !previous.has(id))) {
      playSound("received", source === "send" ? 0.18 : 0);
    }
  }, [playSound]);

  useEffect(() => {
    const controller = new AbortController();
    let activeRequest = false;
    async function reload() {
      if (sending.current || activeRequest || document.hidden) return;
      activeRequest = true;
      const revision = sendRevision.current;
      try {
        const response = await fetch(conversationUrl, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (controller.signal.aborted || sending.current || revision !== sendRevision.current) return;
        if (response.ok) showChat(data, "poll");
        else setError(data.error || "La tienda no está disponible.");
      } catch {
        if (!controller.signal.aborted && !sending.current) setError("No se pudo actualizar el chat. Revisa tu conexión.");
      } finally {
        activeRequest = false;
      }
    }
    void reload();
    const timer = setInterval(reload, 4000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [conversationUrl, showChat]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/tienda-sw.js", { scope: "/tienda/" }).catch(() => undefined);
    }
    const rememberPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPrompt);
    };
    const markInstalled = () => {
      setInstalled(true);
      setInstallHelp(false);
      setInstallPrompt(null);
    };
    if (window.matchMedia("(display-mode: standalone)").matches) markInstalled();
    window.addEventListener("beforeinstallprompt", rememberPrompt);
    window.addEventListener("appinstalled", markInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", rememberPrompt);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  const latestId = chat?.messages.at(-1)?.id;
  useEffect(() => {
    const viewport = scroll.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [latestId, panel]);

  async function refreshMediaChat(source: "poll" | "send" = "send") {
    const revision = ++sendRevision.current;
    try {
      const response = await fetch(conversationUrl, { cache: "no-store" });
      if (!response.ok) return;
      const data: ChatState = await response.json();
      if (revision === sendRevision.current) showChat(data, source);
    } catch {
      // The usual chat refresh will load the note when the connection recovers.
    }
  }

  async function endHandoff() {
    if (changingHandoff) return;
    setChangingHandoff(true);
    setError("");
    try {
      await changeChatHandoff(media, "handoff-end");
      await refreshMediaChat("poll");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo finalizar la atención.");
    } finally {
      setChangingHandoff(false);
    }
  }

  function goToOrdersPage(page: number) {
    sendRevision.current++;
    setOrdersPage(page);
  }

  async function send(message: { text?: string; action?: string; quantity?: number; optionIds?: string[]; observations?: string; repeatOrderId?: string; simulatePayment?: string } | FormData) {
    if (sending.current) return false;
    unlockSounds();
    sending.current = true;
    sendRevision.current++;
    setBusy(true);
    setError("");
    try {
      const isFile = message instanceof FormData;
      const response = await fetch(conversationUrl, {
        method: "POST",
        headers: isFile ? undefined : { "Content-Type": "application/json" },
        body: isFile ? message : JSON.stringify(message),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.code === "ACCOUNT_REQUIRED") {
          const action = !isFile ? message.action : undefined;
          checkoutAfterAccess.current = {
            action: action ?? (chat?.step === "CARRITO" ? "CARRITO_CONFIRMAR" : chat?.step === "DETALLE" ? "COMPRAR_AHORA" : undefined),
          };
          setChat((current) => current?.account ? null : current);
          showAccount("login", data.error);
          return false;
        }
        setError(data.error || "No se pudo enviar el mensaje.");
        return false;
      }
      showChat(data, "send");
      setEmojiOpen(false);
      return true;
    } catch {
      setError("No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.");
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function insertEmoji(emoji: string) {
    const input = messageInput.current;
    if (!input) return;
    const start = input.selectionStart ?? draft.length;
    const end = input.selectionEnd ?? start;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    if (next.length > 2000) return;
    setDraft(next);
    setEmojiOpen(false);
    input.focus();
    requestAnimationFrame(() => input.setSelectionRange(start + emoji.length, start + emoji.length));
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (receipt && chat?.step === "ESPERANDO_COMPROBANTE") {
      const body = new FormData();
      body.append("receipt", receipt);
      if (await send(body)) setReceipt(null);
    } else if (draft.trim() && await send({ text: draft.trim() })) {
      setDraft("");
    }
  }

  async function changeAccount(fields?: {
    mode: Exclude<AccountMode, "recover">; name: string; email: string; password: string; birth_date: string; phone: string;
  }) {
    if (sending.current) return;
    sending.current = true;
    sendRevision.current++;
    setBusy(true);
    setAccountError("");
    try {
      const checkout = checkoutAfterAccess.current;
      const result = await fetch(`${api}/cuenta`, {
        method: fields ? "POST" : "DELETE",
        headers: fields ? { "Content-Type": "application/json" } : undefined,
        body: fields ? JSON.stringify({ ...fields, continueCheckout: Boolean(checkout) }) : undefined,
      });
      const data = await result.json();
      if (!result.ok) {
        setAccountError(data.error || "No se pudo gestionar la sesión.");
        return;
      }
      // Descarta el contenido del visitante mientras llega el de la nueva sesión.
      setChat(null);
      previousMessages.current = null;
      setDraft("");
      setEmojiOpen(false);
      setReceipt(null);
      setDismissedReview("");
      setInvoiceOrderId(null);
      if (!fields) setObservations(null);
      setError("");
      setAccountMode(null);
      setAccountNotice("");
      if (!fields) setAccountEmail("");
      checkoutAfterAccess.current = null;
      setOrdersPage(1);
      setPanel("chat");
      const resumeAction = data.resumeAction ?? (fields?.mode === "register" ? checkout?.action : undefined);
      let fresh: Response | undefined;
      if (resumeAction === "CARRITO_CONFIRMAR" || resumeAction === "COMPRAR_AHORA" || resumeAction === "CARRITO_VER") {
        fresh = await fetch(`${api}?ordersPage=1`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: resumeAction, text: "Continuar con el pedido" }),
        });
      }
      if (!fresh?.ok) fresh = await fetch(`${api}?ordersPage=1`, { cache: "no-store" });
      if (fresh.ok) showChat(await fresh.json(), "history");
      else setError("No se pudo actualizar el chat. Se reintentará automáticamente.");
    } catch {
      setAccountError("No se pudo conectar con la tienda. Inténtalo de nuevo.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function requestPasswordReset() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setAccountError("");
    setAccountNotice("");
    try {
      const response = await fetch(`${api}/cuenta/recuperar`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", email: accountEmail }),
      });
      const result = await response.json();
      if (!response.ok) {
        setAccountError(result.error || "No se pudo solicitar el enlace.");
        return;
      }
      setAccountNotice("Si el correo está registrado en esta tienda, recibirás un enlace para cambiar tu contraseña.");
    } catch {
      setAccountError("No se pudo conectar con la tienda. Inténtalo de nuevo.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function install() {
    if (!installPrompt) {
      setInstallHelp((value) => !value);
      return;
    }
    await installPrompt.prompt().catch(() => setInstallHelp(true));
    setInstallPrompt(null);
  }

  const activeActionIds = new Set(chat?.actions ?? []);
  const activeMessage = chat?.messages.findLast((message) =>
    message.ui_payload?.buttons?.some(({ id }) => activeActionIds.has(id)) ||
    message.ui_payload?.list?.rows.some(({ id }) => activeActionIds.has(id))
  );

  const pendingDemoOrder = demo && chat?.orders.find((order) => order.status === "pending" && !order.paid_at);

  return (
    <main className="min-h-dvh bg-[#f4f2ee] text-[#172c3a]">
      <header className="bg-[#172c3a] text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-xl bg-amber-300 p-2 text-[#172c3a]"><ShoppingBag className="size-5" /></div>
            <h1 className="truncate text-lg font-bold">{name}</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {reservationsEnabled && <Link href={`/tienda/${encodeURIComponent(slug)}/reservar`} className="inline-flex min-h-10 items-center rounded-lg bg-amber-300 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-amber-200">Reservar mesa</Link>}
            {!installed && !demo && (
              <button type="button" onClick={install} className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-400/50 px-3 py-2 text-sm hover:bg-white/10">
                <Download className="size-4" /> Instalar
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-3 px-3 py-4 sm:px-7 sm:py-6">
        {installHelp && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">Abre el menú del navegador y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla de inicio</strong>.</p>}
        {demo && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><strong>Modo demo.</strong> Usa datos ficticios. Los pagos son simulados.</p>}
        {chat && !demo && (
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${chat.account ? "border-stone-200 bg-white" : "border-amber-300 bg-amber-50"}`}>
            {chat.account ? (
              <>
                <div className="min-w-0 break-words">
                  <p className="font-semibold">{chat.account.name}</p>
                  <p className="text-xs text-slate-600">{chat.account.email}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => void changeAccount()} className="rounded-lg border border-stone-300 px-3 py-1.5 hover:bg-stone-50 disabled:opacity-50">Cerrar sesión</button>
              </>
            ) : (
              <>
                <div className="max-w-lg">
                  <p className="font-bold text-slate-900">Con tu cuenta, tus pedidos quedan guardados</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-700">Puedes explorar el menú y armar tu carrito. Al confirmar, entra o crea una cuenta para ver tus pedidos y facturas, y volver a pedir lo que te gustó.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => showAccount("register")}
                    className={`min-h-11 rounded-lg bg-amber-300 px-4 py-2 font-bold text-slate-950 shadow-sm hover:bg-amber-200 disabled:opacity-50 ${!accountMode ? "motion-safe:animate-[pulse_1.6s_ease-in-out_3]" : ""}`}>
                    Crear mi cuenta
                  </button>
                  <button type="button" disabled={busy} onClick={() => showAccount("login")} className="min-h-11 rounded-lg border border-amber-400/70 bg-white px-3 py-2 font-medium hover:bg-amber-50 disabled:opacity-50">Iniciar sesión</button>
                </div>
              </>
            )}
          </div>
        )}
        {accountMode && !chat?.account && (
          <form
            key={accountMode}
            ref={accountForm}
            onSubmit={(event) => {
              event.preventDefault();
              if (accountMode === "recover") {
                void requestPasswordReset();
                return;
              }
              const data = new FormData(event.currentTarget);
              void changeAccount({
                mode: accountMode,
                name: String(data.get("name") ?? ""),
                email: String(data.get("email") ?? ""),
                password: String(data.get("password") ?? ""),
                birth_date: String(data.get("birth_date") ?? ""),
                phone: String(data.get("phone") ?? ""),
              });
            }}
            className="grid gap-3 rounded-xl border border-stone-200 bg-white p-3 sm:max-w-lg"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold">{accountMode === "register" ? "Crear cuenta" : accountMode === "recover" ? "Recuperar acceso" : "Iniciar sesión"}</h2>
              <button type="button" aria-label="Cerrar formulario" disabled={busy} onClick={() => { setAccountMode(null); setAccountNotice(""); setAccountError(""); }}><X className="size-4" /></button>
            </div>
            {accountMode === "register" && (
              <label className="grid gap-1 text-sm font-medium">
                Nombre
                <input name="name" required maxLength={120} autoComplete="name" className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
              </label>
            )}
            <label className="grid gap-1 text-sm font-medium">
              Correo de tu cuenta
              <input name="email" type="email" required maxLength={254} autoComplete="username" value={accountEmail}
                onChange={(event) => setAccountEmail(event.target.value)} className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
            </label>
            {accountMode !== "recover" && <label className="grid gap-1 text-sm font-medium">
              Contraseña
              <input name="password" type="password" required minLength={8} maxLength={72} autoComplete={accountMode === "register" ? "new-password" : "current-password"} className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
            </label>}
            {accountMode === "register" && (
              <>
                <p className="text-xs text-slate-600">Usa al menos 8 caracteres.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid min-w-0 gap-1 text-sm font-medium">
                    Fecha de cumpleaños (opcional)
                    <input name="birth_date" type="date" autoComplete="bday" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-base" />
                  </label>
                  <label className="grid min-w-0 gap-1 text-sm font-medium">
                    Celular (opcional)
                    <input name="phone" type="tel" maxLength={24} autoComplete="tel" className="min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-base" />
                  </label>
                </div>
                <p className="text-xs text-slate-600">La tienda puede usar la fecha para saludos y promociones de cumpleaños.</p>
              </>
            )}
            {accountMode === "recover" && <p className="text-sm text-slate-600">Tu usuario es el correo que usaste al registrarte.</p>}
            {accountNotice && <p role="status" className="rounded-lg bg-sky-50 p-2 text-sm text-sky-900">{accountNotice}</p>}
            <button type="submit" disabled={busy} className="justify-self-start rounded-lg bg-[#172c3a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {accountMode === "register" ? "Registrar cuenta" : accountMode === "recover" ? "Enviar enlace" : "Entrar"}
            </button>
            {accountMode === "login" && <button type="button" disabled={busy} onClick={() => showAccount("recover")} className="justify-self-start text-sm font-semibold text-sky-900 underline">¿Olvidaste tu acceso?</button>}
            {accountMode === "recover" && <button type="button" disabled={busy} onClick={() => showAccount("login")} className="justify-self-start text-sm font-semibold text-sky-900 underline">Volver a iniciar sesión</button>}
          </form>
        )}
        {accountError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{accountError}</p>}
        <nav aria-label="Tienda" className="flex gap-2 lg:hidden">
          <button type="button" aria-pressed={panel === "chat"} onClick={() => setPanel("chat")} className="rounded-lg px-4 py-2 text-sm font-semibold aria-pressed:bg-[#172c3a] aria-pressed:text-white">Chat</button>
          <button type="button" aria-pressed={panel === "orders"} onClick={() => setPanel("orders")} className="rounded-lg px-4 py-2 text-sm font-semibold aria-pressed:bg-[#172c3a] aria-pressed:text-white">Mis pedidos</button>
        </nav>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <section aria-labelledby="store-chat" className={`${panel === "chat" ? "flex" : "hidden lg:flex"} h-[min(780px,calc(100dvh-15rem))] min-h-96 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:h-[min(780px,calc(100dvh-12rem))]`}>
            <div className="flex items-center gap-3 border-b border-stone-200 px-4 py-3">
              <MessageCircle className="size-5 text-sky-800" />
              <div><h2 id="store-chat" className="font-bold">Chat con la tienda</h2><p className="text-xs text-slate-600">{chat?.paused ? "Atención por un asesor" : "Asistente de pedidos"}</p></div>
              <button type="button" aria-label={soundsEnabled ? "Silenciar mensajes" : "Activar sonido de mensajes"} onClick={toggleSounds} className="ml-auto shrink-0 rounded-lg p-2 text-slate-600 hover:bg-stone-100">
                {soundsEnabled ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
              </button>
              {chat?.advisorReady && <ChatCallControl key={mediaIdentity} endpoint={media} participant="customer" />}
            </div>
            {chat && (
              <div className="flex flex-wrap items-center justify-between gap-1 border-b border-stone-200 px-4 py-1.5 text-xs">
                {chat.advisorReady || chat.advisorWaiting ? (
                  <>
                    <span role="status" className="text-slate-600">{chat.advisorReady ? "Atención con asesor" : "Esperando que un asesor acepte"}</span>
                    <button type="button" className="min-h-8 font-semibold text-sky-900 underline underline-offset-2" disabled={busy || changingHandoff} onClick={() => void endHandoff()}>
                      {chat.advisorReady ? "Finalizar atención" : "Cancelar solicitud"}
                    </button>
                  </>
                ) : <button type="button" className="ml-auto min-h-8 font-semibold text-sky-900 underline underline-offset-2" disabled={busy || changingHandoff} onClick={() => void send({ text: "Hablar con un asesor" })}>Hablar con un asesor</button>}
              </div>
            )}
            {pendingDemoOrder && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs sm:px-4">
                <span>Pedido de prueba #{pendingDemoOrder.id.slice(0, 8).toUpperCase()}</span>
                <button type="button" disabled={busy || loadingOrders} onClick={() => void send({ simulatePayment: pendingDemoOrder.id })}
                  className="min-h-9 rounded-lg bg-amber-200 px-3 font-semibold text-amber-950 hover:bg-amber-300 disabled:opacity-50">
                  Simular pago
                </button>
              </div>
            )}
            <div ref={scroll} aria-live="polite" className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#faf9f7] p-3 sm:p-5">
              {chat && !chat.messages.length && (
                <div className="mx-auto max-w-sm space-y-3 py-8 text-center">
                  <p>Hola. Consulta el menú, arma tu pedido o conversa con el negocio.</p>
                  <button type="button" disabled={busy} onClick={() => void send({ text: "Hola" })} className="rounded-xl bg-[#172c3a] px-4 py-2 text-sm font-semibold text-white">Empezar pedido</button>
                </div>
              )}
              {chat?.messages.map((message) => {
                const own = message.sender === "customer";
                const ui = message.ui_payload;
                return (
                  <article key={message.id} className={`w-fit max-w-[95%] rounded-xl px-3 py-2.5 text-sm sm:max-w-[83%] ${own ? "ml-auto bg-[#244357] text-white" : "border border-stone-200 bg-white"}`}>
                    {message.sender === "human" && <p className="mb-1 text-xs font-semibold text-sky-900">Asesor</p>}
                    {ui?.imageUrl && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={ui.imageUrl} alt="Producto" className="mb-2 h-52 w-full rounded-lg object-cover" onError={(event) => { event.currentTarget.hidden = true; }} />
                    )}
                    {ui?.receiptId && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={`${api}/comprobante/${ui.receiptId}`} alt="Comprobante de pago" className="mb-2 h-60 w-60 max-w-full rounded-lg object-contain" />
                    )}
                    <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"><MessageText text={ui?.text ?? message.content} /></div>
                    {message.msg_type === "audio" && <ChatVoiceNote endpoint={media} id={message.id} />}
                    {ui?.documentUrl && /^https?:\/\//.test(ui.documentUrl) && <a href={ui.documentUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-sky-800 underline">{ui.documentFilename || "Abrir documento"}</a>}
                    {ui?.ctaUrl && /^https?:\/\//.test(ui.ctaUrl.url) && <a href={ui.ctaUrl.url} className="mt-2 inline-block text-sm font-semibold text-sky-800 underline">{ui.ctaUrl.label}</a>}
                    {message.id === activeMessage?.id && (
                      <div className="mt-3 grid gap-2">
                        {ui?.buttons?.filter(({ id }) => activeActionIds.has(id) && !id.startsWith("CARRITO_CANTIDAD_")).map(({ id, title }) => id.startsWith("CARRITO_SUMAR_") ? (
                          <ProductOrderPicker key={id} label={title} busy={busy} currency={currency}
                            options={chat?.selectedProduct?.options} basePrice={chat?.selectedProduct?.price} available={chat?.selectedProduct?.available}
                            onAdd={(quantity, optionIds) => send({ action: id, text: `Agregar ${quantity}`, quantity, optionIds })} />
                        ) : (
                          <button key={id} type="button" disabled={busy} onClick={() => void send({ action: id, text: title })} className="rounded-lg border border-sky-900/20 px-3 py-2 text-left font-semibold text-sky-950 hover:bg-sky-50 disabled:opacity-60">{title}</button>
                        ))}
                        {ui?.list?.rows.filter(({ id }) => activeActionIds.has(id)).map(({ id, title, description }) => (
                          <button key={id} type="button" disabled={busy} onClick={() => void send({ action: id, text: title })} className="rounded-lg border border-stone-200 px-3 py-2 text-left hover:bg-amber-50 disabled:opacity-60">
                            <span className="block font-semibold">{title}</span>{description && <span className="block text-xs text-slate-600">{description}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {orderReview && dismissedReview === orderReview.id && (
              <button type="button" className="mx-3 my-2 min-h-11 rounded-lg border border-sky-300 px-3 text-sm font-semibold text-sky-900 hover:bg-sky-50" onClick={() => setDismissedReview("")}>
                Revisar pedido
              </button>
            )}
            <form onSubmit={submitMessage} onKeyDown={(event) => {
              if (event.key === "Escape" && emojiOpen) setEmojiOpen(false);
            }} className="relative space-y-2 border-t border-stone-200 p-2 sm:p-3">
              {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
              {receipt && chat?.step === "ESPERANDO_COMPROBANTE" && <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 p-2 text-sm"><span className="truncate">{receipt.name}</span><button type="button" aria-label="Quitar comprobante" onClick={() => setReceipt(null)}><X className="size-4" /></button></div>}
              <div className="flex gap-1.5 sm:gap-2">
                <button type="button" aria-label="Abrir emojis" aria-expanded={emojiOpen} aria-controls="store-emoji-picker" disabled={busy} onClick={() => {
                  unlockSounds();
                  setEmojiOpen((open) => !open);
                }} className="shrink-0 rounded-lg border border-stone-300 px-2.5 text-slate-600 hover:bg-amber-50">
                  <Smile className="size-5" />
                </button>
                {emojiOpen && (
                  <div id="store-emoji-picker" role="group" aria-label="Emojis" className="absolute bottom-full left-2 z-10 mb-2 grid grid-cols-8 gap-0.5 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg sm:left-3">
                    {emojis.map(([emoji, label]) => (
                      <button type="button" key={label} aria-label={label} onClick={() => insertEmoji(emoji)} className="size-8 rounded-md text-lg hover:bg-amber-50 sm:size-9">
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
                {chat?.step === "ESPERANDO_COMPROBANTE" && <>
                  <input type="file" ref={receiptInput} aria-label="Imagen del comprobante" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = "";
                    if (selected && selected.size > 5 * 1024 * 1024) setError("El comprobante puede pesar hasta 5 MB.");
                    else if (selected) { setError(""); setReceipt(selected); }
                  }} />
                  <button type="button" disabled={busy} onClick={() => receiptInput.current?.click()} aria-label="Adjuntar comprobante" className="rounded-lg border border-stone-300 px-2.5"><Paperclip className="size-4" /></button>
                </>}
                <input ref={messageInput} aria-label="Mensaje" value={draft} maxLength={2000} onClick={unlockSounds} onChange={(event) => setDraft(event.target.value)} placeholder={chat?.step === "CARRITO_CANTIDAD" ? "Escribe la cantidad" : "Escribe un mensaje"} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-base" />
                {chat?.advisorReady && <VoiceNoteComposer key={mediaIdentity} endpoint={media} disabled={busy || changingHandoff} onSent={() => { void refreshMediaChat(); }} />}
                <button type="submit" aria-label="Enviar" disabled={busy || (!draft.trim() && !(receipt && chat?.step === "ESPERANDO_COMPROBANTE"))} className="rounded-lg bg-[#172c3a] px-3 text-white disabled:opacity-50"><Send className="size-4" /></button>
              </div>
            </form>
          </section>

          <section aria-labelledby="store-orders" aria-busy={loadingOrders} className={`${panel === "orders" ? "block" : "hidden lg:block"} self-start rounded-2xl border border-stone-200 bg-white p-4 shadow-sm`}>
            <h2 id="store-orders" className="mb-3 flex items-center gap-2 font-bold"><ShoppingBag className="size-4" /> Mis pedidos</h2>
            {!chat?.orders.length && <p className="text-sm text-slate-600">Tus pedidos aparecerán aquí.</p>}
            <ul className="divide-y divide-stone-200">
              {chat?.orders.map((order) => (
                <li key={order.id} className="space-y-1 py-3 text-sm">
                  <a className="font-bold text-sky-900 underline" href={`/pedido/${order.id}`}>Pedido #{order.id.slice(0, 8).toUpperCase()}</a>
                  <p>{orderProductNames(order.items, order.product_name)}</p>
                  <p className="font-semibold">{formatMoney(order.total, currency)}</p>
                  {order.fulfillment_mode && (
                    <p className="text-xs text-slate-600">{orderFulfillmentLabels[order.fulfillment_mode]}</p>
                  )}
                  <p className="text-xs text-slate-600">
                    {order.payment_method === "cash" && order.status === "pending"
                      ? "Pedido recibido"
                      : order.status === "delivered" ? orderCompletedLabel(order.fulfillment_mode)
                        : order.status === "ready" ? orderReadyLabel(order.fulfillment_mode)
                          : orderLabels[order.status] ?? order.status}
                  </p>
                  {order.payment_method && (
                    <p className="text-xs text-slate-600">
                      {paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode)}
                      {order.payment_method === "cash" && order.status !== "cancelled" &&
                        (order.paid_at ? " · Pagado" : " · Pendiente de cobro")}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {demo && order.status === "pending" && !order.paid_at && (
                      <button type="button" disabled={busy || loadingOrders} onClick={() => {
                        setPanel("chat");
                        void send({ simulatePayment: order.id });
                      }} className="inline-flex min-h-11 items-center rounded-lg bg-amber-100 px-2.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 disabled:opacity-50">
                        Simular pago
                      </button>
                    )}
                    {order.paid_at && (
                      <button
                        type="button"
                        onClick={() => setInvoiceOrderId(order.id)}
                        aria-label={`Ver factura del pedido #${order.id.slice(0, 8).toUpperCase()}`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                      >
                        <Eye className="size-4" aria-hidden="true" /> Ver factura
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy || loadingOrders}
                      onClick={() => {
                        setPanel("chat");
                        void send({ repeatOrderId: order.id });
                      }}
                      aria-label={`Repetir pedido #${order.id.slice(0, 8).toUpperCase()}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-sky-900 hover:bg-stone-100 disabled:opacity-45"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" /> Repetir pedido
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            {history && history.pages > 1 && (
              <nav aria-label="Páginas de pedidos" className="mt-2 flex items-center justify-between gap-2 border-t border-stone-200 pt-3">
                <button
                  type="button"
                  aria-label="Página anterior"
                  disabled={busy || loadingOrders || history.page === 1}
                  onClick={() => goToOrdersPage(history.page - 1)}
                  className="grid size-11 shrink-0 place-items-center rounded-lg border border-stone-300 hover:bg-stone-100 disabled:opacity-40"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <p aria-live="polite" className="text-center text-xs text-slate-600">
                  {loadingOrders ? "Cargando…" : `Página ${history.page} de ${history.pages}`}
                </p>
                <button
                  type="button"
                  aria-label="Página siguiente"
                  disabled={busy || loadingOrders || history.page === history.pages}
                  onClick={() => goToOrdersPage(history.page + 1)}
                  className="grid size-11 shrink-0 place-items-center rounded-lg border border-stone-300 hover:bg-stone-100 disabled:opacity-40"
                >
                  <ChevronRight className="size-5" />
                </button>
              </nav>
            )}
          </section>
        </div>
      </div>
      {invoiceOrderId && (
        <InvoicePreviewDialog key={invoiceOrderId} orderId={invoiceOrderId}
          src={`/tienda/${encodeURIComponent(slug)}/facturas/${invoiceOrderId}`} onClose={() => setInvoiceOrderId(null)} />
      )}
      {orderReview && dismissedReview !== orderReview.id && !accountMode && !invoiceOrderId && (
        <OrderReviewDialog
          key={orderReview.id}
          review={orderReview}
          observations={observations ?? orderReview.observations ?? ""}
          onObservationsChange={setObservations}
          busy={busy}
          error={error}
          onConfirm={() => { void send({ action: reviewAction(orderReview.id, "ENVIAR"), observations: observations ?? orderReview.observations ?? "" }); }}
          onBack={() => { void send({ action: reviewAction(orderReview.id, "VOLVER") }); }}
          onDismiss={() => setDismissedReview(orderReview.id)}
        />
      )}
    </main>
  );
}
