"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Eye, Headset, LogIn, LogOut, MessageCircle, Paperclip, ReceiptText, RotateCcw, Send, Settings, ShoppingBag, Smile, UserPlus, UserRound, Volume2, VolumeX, X } from "lucide-react";
import { useChatSounds } from "@/lib/chat-sounds";
import { chatReplyDelay } from "@/lib/chat-reply-delay";
import { digitalAccessLabel, digitalAccessPath, type DigitalAccess } from "@/lib/digital-delivery";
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
import StorefrontDialog from "@/components/StorefrontDialog";
import { StorefrontCategoryGallery, StorefrontCategoryPicker } from "@/components/StorefrontCategories";
import { checkoutTableStep, orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { paymentMethodLabel, type PaymentMethod, type TransferProvider } from "@/lib/payment-methods";
import type { StorefrontCatalogPhoto, StorefrontMessageUi } from "@/lib/storefront-channel";
import { canSwitchStorefrontCategory, readStorefrontCategoryAction, storefrontCategoryAction, type StorefrontCategory } from "@/lib/storefront-catalog";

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
  digital_access: DigitalAccess | null;
  can_cancel: boolean;
  is_table_bill?: boolean;
};
type ChatState = {
  account: { name: string; email: string } | null;
  messages: ChatMessage[];
  orders: ChatOrder[];
  orderHistory: { page: number; pages: number };
  orderReview?: CheckoutReview | null;
  selectedProduct?: { id: string; price: string; available: number; options: ProductOption[] } | null;
  catalogPhotos?: Record<string, StorefrontCatalogPhoto>;
  actions: string[];
  step: string;
  paused: boolean;
  advisorWaiting: boolean;
  advisorReady: boolean;
};
type CatalogPreview = { id: string; title: string; src: string; description?: string };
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
const storeTabs = [
  { id: "chat", label: "Chat", icon: MessageCircle, section: "store-chat-panel" },
  { id: "orders", label: "Mis pedidos", icon: ReceiptText, section: "store-orders-panel" },
] as const;
const settingsAction = "flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm font-semibold hover:bg-stone-100 disabled:opacity-50";
const quickAction = "grid size-11 shrink-0 place-items-center rounded-xl text-[#244357] hover:bg-stone-100 disabled:opacity-45";

function MessageText({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s*]+|\*[^*\n]+\*)/g).map((part, index) => {
    if (/^https?:\/\//.test(part)) return <a key={index} href={part} target="_blank" rel="noreferrer" className="underline decoration-current/40">{part}</a>;
    if (part.startsWith("*") && part.endsWith("*")) return <strong key={index}>{part.slice(1, -1)}</strong>;
    return part;
  });
}

function CatalogThumbnail({ photo, title, onOpen }: { photo: StorefrontCatalogPhoto; title: string; onOpen: (src: string) => void }) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const src = [photo.imageUrl, photo.fallbackUrl].find((url) => url && !failedSources.includes(url));
  if (!src) return null;

  return (
    <button type="button" aria-label={`Ampliar foto de ${title}`} aria-haspopup="dialog"
      onClick={() => onOpen(src)} className="m-1.5 ml-0 size-14 shrink-0 overflow-hidden rounded-md bg-stone-100 hover:ring-2 hover:ring-amber-400 sm:size-16">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={64} height={64} loading="lazy" decoding="async" className="size-full object-cover"
        onError={() => setFailedSources((failed) => [...failed, src])} />
    </button>
  );
}

export default function Storefront({ slug, name, currency, demo, reservationsEnabled }: {
  slug: string; name: string; currency: string; demo?: boolean; reservationsEnabled?: boolean;
}) {
  const api = `/api/tienda/${encodeURIComponent(slug)}`;
  const media = `${api}/media`;
  const [chat, setChat] = useState<ChatState | null>(null);
  const [pendingChat, setPendingChat] = useState<{ messages: ChatMessage[]; typing: boolean } | null>(null);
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<AccountMode | null>(null);
  const [accountError, setAccountError] = useState("");
  const [accountNotice, setAccountNotice] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);
  const [catalogPreview, setCatalogPreview] = useState<CatalogPreview | null>(null);
  const checkoutAfterAccess = useRef<{ action?: string } | null>(null);
  const accountForm = useRef<HTMLFormElement>(null);
  const sending = useRef(false);
  const sendRevision = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const receiptInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLInputElement>(null);
  const previousMessages = useRef<Set<string> | null>(null);
  const storefront = useRef<HTMLElement>(null);
  const { enabled: soundsEnabled, toggle: toggleSounds, unlock: unlockSounds, play: playSound } = useChatSounds();

  useEffect(() => {
    if (accountMode) accountForm.current?.querySelector("input")?.focus();
  }, [accountMode]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const page = storefront.current;
    if (!viewport || !page) return;
    const fit = () => {
      if (viewport.scale === 1 && viewport.height > 0 && window.matchMedia("(max-width: 63.999rem)").matches) {
        page.style.setProperty("--store-height", `${viewport.height}px`);
      }
      else page.style.removeProperty("--store-height");
    };
    fit();
    viewport.addEventListener("resize", fit);
    return () => viewport.removeEventListener("resize", fit);
  }, []);

  function showAccount(mode: AccountMode, notice = "") {
    setSettingsOpen(false);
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

  async function refreshMediaChat(source: "poll" | "send" = "send") {
    if (sending.current) return;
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
    const revision = ++sendRevision.current;
    const isFile = message instanceof FormData;
    const before = previousMessages.current;
    const outgoing = isFile ? "📎 Comprobante de pago adjunto"
      : message.repeatOrderId ? `Repetir pedido #${message.repeatOrderId.slice(0, 8).toUpperCase()}`
        : message.text?.trim();
    if (outgoing) {
      setPendingChat({
        messages: [...(chat?.messages ?? []), {
          id: `pending-${revision}`, sender: "customer", content: outgoing,
          created_at: new Date().toISOString(), ui_payload: null, msg_type: "text",
        }],
        typing: false,
      });
    }
    setBusy(true);
    setError("");
    try {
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
      const next: ChatState = data;
      playSound("sent");
      const lastCustomer = before && outgoing
        ? next.messages.findLastIndex((item) => item.sender === "customer" && !before.has(item.id))
        : -1;
      const catalogNavigation = !isFile && (message.action === "CAT_FISICO" || readStorefrontCategoryAction(message.action));
      if (!catalogNavigation && before && lastCustomer !== -1) {
        for (let index = lastCustomer + 1; index < next.messages.length; index++) {
          const reply = next.messages[index];
          if (reply.sender !== "bot" || before.has(reply.id)) continue;
          setPendingChat({ messages: next.messages.slice(0, index), typing: true });
          await new Promise((resolve) => setTimeout(resolve, chatReplyDelay(reply.ui_payload?.text ?? reply.content)));
        }
      }
      showChat(next, "poll");
      setEmojiOpen(false);
      return true;
    } catch {
      setError("No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.");
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
      setPendingChat(null);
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
    if (sending.current) return;
    if (receipt && chat?.step === "ESPERANDO_COMPROBANTE") {
      const body = new FormData();
      body.append("receipt", receipt);
      if (await send(body)) setReceipt(null);
    } else if (draft.trim()) {
      setDraft("");
      if (!await send({ text: draft.trim() })) setDraft((current) => current || draft);
    }
  }

  async function changeAccount(fields?: {
    mode: Exclude<AccountMode, "recover">; name: string; email: string; emailConfirmation: string; password: string; birth_date: string; phone: string;
  }) {
    if (sending.current) return;
    if (fields?.mode === "register" && fields.email.trim().toLowerCase() !== fields.emailConfirmation.trim().toLowerCase()) {
      setAccountError("El correo y su confirmación deben coincidir.");
      accountForm.current?.querySelector<HTMLInputElement>('[name="emailConfirmation"]')?.focus();
      return;
    }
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
      setSettingsOpen(false);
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
  const messages = pendingChat?.messages ?? chat?.messages;
  const typing = pendingChat?.typing ?? false;
  const latestId = messages?.at(-1)?.id;
  const activeMessageId = activeMessage?.id;
  const tableMenuId = chat?.step === checkoutTableStep ? activeMessageId : undefined;
  const recentCatalog = chat?.messages.findLast(message => message.ui_payload?.catalog);
  const catalog = recentCatalog?.ui_payload?.catalog;
  const categoryPicker = !chat?.paused && canSwitchStorefrontCategory(chat?.step) && catalog?.categories.length ? catalog : null;
  const showLegacyCatalogShortcut = !categoryPicker && !chat?.paused && chat?.step === "CATALOGO" &&
    activeMessage?.ui_payload?.list?.sectionTitle === "Físicos";
  const galleryId = categoryPicker && chat?.step === "CATALOGO" && !categoryPicker.selectedKey && recentCatalog?.id === latestId ? latestId : undefined;
  const catalogMessageId = galleryId ?? (activeMessageId === latestId &&
    activeMessage?.ui_payload?.list?.rows.some(({ id }) => id.startsWith("PROD_")) ? activeMessageId : undefined);

  function selectCategory(category: StorefrontCategory | null) {
    void send(category ? { action: storefrontCategoryAction(category.key), text: category.name }
      : { action: "CAT_FISICO", text: "Ver todas las categorías" });
  }
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    const menu = viewport.querySelector("[data-current-catalog], [data-current-table-menu]");
    if (menu) {
      viewport.scrollTop += menu.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 12;
    } else {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [latestId, activeMessageId, catalogMessageId, tableMenuId, panel, typing]);

  const pendingDemoOrder = demo && chat?.orders.find((order) => order.status === "pending" && !order.paid_at);
  const reservationHref = reservationsEnabled ? `/tienda/${encodeURIComponent(slug)}/reservar` : null;

  return (
    // Browser-injected styles can reset the display of every <main> outside the utility layer.
    <main ref={storefront} style={{ display: "flex" }} className="fixed inset-x-0 top-0 h-[var(--store-height,100dvh)] flex-col overflow-hidden bg-[#f4f2ee] font-sans text-[#172c3a] lg:h-dvh">
      <header className="shrink-0 bg-[#172c3a] pt-[env(safe-area-inset-top)] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-3 sm:px-6">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-300 text-[#172c3a]">
            <ShoppingBag className="size-5" aria-hidden="true" />
          </div>
          <h1 className="min-w-0 flex-1 truncate text-lg font-bold sm:text-xl" title={name}>{name}</h1>
          {reservationHref && <Link href={reservationHref} className="hidden min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-amber-200 hover:bg-white/10 lg:inline-flex">
            <CalendarDays className="size-5" aria-hidden="true" /> Reservar mesa
          </Link>}
          <button type="button" aria-label="Ajustes" title="Ajustes" aria-haspopup="dialog" aria-expanded={settingsOpen}
            onClick={() => { setAccountError(""); setSettingsOpen(true); }}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/15 text-white hover:bg-white/10">
            <Settings className="size-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {settingsOpen && (
        <StorefrontDialog title="Ajustes" onClose={() => setSettingsOpen(false)}>
          <div className="space-y-1 p-2.5">
            {!demo && chat?.account && (
              <div className="mb-2 flex items-center gap-3 rounded-xl bg-stone-100 p-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-200 text-[#172c3a]"><UserRound className="size-5" aria-hidden="true" /></span>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-sm font-bold">{chat.account.name}</p>
                  <p className="text-xs text-slate-600">{chat.account.email}</p>
                </div>
              </div>
            )}
            {!demo && chat && !chat.account && (
              <>
                <button type="button" disabled={busy} className={settingsAction} onClick={() => showAccount("login")}>
                  <LogIn className="size-5 shrink-0" aria-hidden="true" /> Iniciar sesión
                </button>
                <button type="button" disabled={busy} className={settingsAction} onClick={() => showAccount("register")}>
                  <UserPlus className="size-5 shrink-0" aria-hidden="true" /> Crear cuenta
                </button>
              </>
            )}
            {!demo && <Link href="/" className={settingsAction}>
              <UserRound className="size-5 shrink-0" aria-hidden="true" /> Acceso del equipo
            </Link>}
            <button type="button" role="switch" aria-checked={soundsEnabled} className={settingsAction} onClick={toggleSounds}>
              {soundsEnabled ? <Volume2 className="size-5 shrink-0" aria-hidden="true" /> : <VolumeX className="size-5 shrink-0" aria-hidden="true" />}
              <span className="flex-1">Sonido de mensajes</span>
              <span className={`flex h-6 w-10 shrink-0 items-center rounded-full px-1 ${soundsEnabled ? "justify-end bg-amber-400" : "bg-slate-300"}`} aria-hidden="true">
                <span className="size-4 rounded-full bg-white shadow-sm" />
              </span>
            </button>
            {!installed && !demo && (
              <>
                <button type="button" className={settingsAction} onClick={() => void install()}>
                  <Download className="size-5 shrink-0" aria-hidden="true" /> Instalar aplicación
                </button>
                {installHelp && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-slate-700">Abre el menú del navegador y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla de inicio</strong>.</p>}
              </>
            )}
            {!demo && chat?.account && (
              <button type="button" disabled={busy} className={`${settingsAction} text-rose-800`} onClick={() => void changeAccount()}>
                <LogOut className="size-5 shrink-0" aria-hidden="true" /> Cerrar sesión
              </button>
            )}
            {accountError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{accountError}</p>}
          </div>
        </StorefrontDialog>
      )}
      {accountMode && !chat?.account && (
        <StorefrontDialog title={accountMode === "register" ? "Crear cuenta" : accountMode === "recover" ? "Recuperar acceso" : "Iniciar sesión"} busy={busy}
          onClose={() => { setAccountMode(null); setAccountNotice(""); setAccountError(""); }}>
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
                emailConfirmation: String(data.get("emailConfirmation") ?? ""),
                password: String(data.get("password") ?? ""),
                birth_date: String(data.get("birth_date") ?? ""),
                phone: String(data.get("phone") ?? ""),
              });
            }}
            className="grid gap-3 p-4"
          >
            {accountNotice && <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-slate-800">{accountNotice}</p>}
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
            {accountMode === "register" && (
              <label className="grid gap-1 text-sm font-medium">
                Confirma tu correo
                <input name="emailConfirmation" type="email" required maxLength={254} autoComplete="off"
                  className="rounded-lg border border-stone-300 px-3 py-2 text-base" />
              </label>
            )}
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
            {accountError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{accountError}</p>}
            <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-[#172c3a] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {accountMode === "register" ? "Registrar cuenta" : accountMode === "recover" ? "Enviar enlace" : "Entrar"}
            </button>
            <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm font-semibold text-sky-900">
              {accountMode === "login" ? (
                <>
                  <button type="button" disabled={busy} onClick={() => showAccount("recover")} className="min-h-11 underline">¿Olvidaste tu acceso?</button>
                  <button type="button" disabled={busy} onClick={() => showAccount("register")} className="min-h-11 underline">Crear cuenta</button>
                </>
              ) : (
                <button type="button" disabled={busy} onClick={() => showAccount("login")} className="min-h-11 underline">Volver a iniciar sesión</button>
              )}
            </div>
          </form>
        </StorefrontDialog>
      )}
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden lg:gap-3 lg:px-6 lg:py-4">
        {demo && <p className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs lg:rounded-xl lg:border"><strong>Modo demo.</strong> Usa datos ficticios. Los pagos son simulados.</p>}
        <div className="flex min-h-0 flex-1 overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[minmax(0,1fr)] lg:gap-4">
          <section id="store-chat-panel" aria-labelledby="store-chat" className={`${panel === "chat" ? "flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white lg:rounded-2xl lg:border lg:border-stone-200 lg:shadow-sm`}>
            <div className="flex shrink-0 items-center gap-2.5 border-b border-stone-200 px-3 py-2 sm:px-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#e8eff2] text-[#244357]"><MessageCircle className="size-5" aria-hidden="true" /></span>
              <div className="min-w-0 flex-1"><h2 id="store-chat" className="font-bold">Chat con la tienda</h2><p className="text-xs text-slate-600">{chat?.paused ? "Atención por un asesor" : "Asistente de pedidos"}</p></div>
              {chat?.advisorReady && <ChatCallControl key={mediaIdentity} endpoint={media} participant="customer" />}
              {chat && !chat.advisorReady && !chat.advisorWaiting && (
                <button type="button" aria-label="Hablar con un asesor" title="Hablar con un asesor" disabled={busy || changingHandoff}
                  onClick={() => void send({ text: "Hablar con un asesor" })} className={quickAction}>
                  <Headset className="size-5" aria-hidden="true" />
                </button>
              )}
            </div>
            {(chat?.advisorReady || chat?.advisorWaiting) && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-b border-stone-200 bg-sky-50 px-3 py-1 text-xs sm:px-4">
                <span role="status" className="text-slate-700">{chat.advisorReady ? "Atención con asesor" : "Esperando que un asesor acepte"}</span>
                <button type="button" className="min-h-9 font-semibold text-sky-900 underline underline-offset-2" disabled={busy || changingHandoff} onClick={() => void endHandoff()}>
                  {chat.advisorReady ? "Finalizar atención" : "Cancelar solicitud"}
                </button>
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
            {categoryPicker && <StorefrontCategoryPicker catalog={categoryPicker} busy={busy} onSelect={selectCategory} />}
            {showLegacyCatalogShortcut && (
              <div className="shrink-0 border-b border-stone-200 px-3 py-1.5 sm:px-4">
                <button type="button" disabled={busy} onClick={() => selectCategory(null)}
                  className="min-h-10 rounded-lg border border-stone-300 bg-stone-50 px-3 text-sm font-semibold hover:bg-amber-50 disabled:opacity-60">Ver categorías del menú</button>
              </div>
            )}
            <div ref={scroll} role="region" aria-label="Mensajes y opciones del chat" aria-live="polite" tabIndex={0}
              style={{ flex: "1 1 0px", minHeight: 0, overflowY: "auto" }}
              className="space-y-3 overscroll-contain bg-[#faf9f7] p-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-800 sm:p-5">
              {chat && !messages?.length && (
                <div className="mx-auto max-w-md space-y-4 py-4 sm:py-8">
                  <div className="space-y-3 text-center">
                    <p>Consulta el menú y arma tu pedido.</p>
                    <button type="button" disabled={busy} onClick={() => void send({ text: "Hola" })} className="min-h-11 rounded-xl bg-[#172c3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#244357] disabled:opacity-50">Empezar pedido</button>
                  </div>
                  {!demo && !chat.account && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                      <p className="font-bold text-slate-900">Tus pedidos, en una sola cuenta</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">Usa tu cuenta para confirmar pedidos, consultar tus facturas y repetir lo que te gustó.</p>
                      <button type="button" disabled={busy} onClick={() => showAccount("register")}
                        className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg bg-amber-300 px-3 font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-50 motion-safe:animate-[pulse_1.6s_ease-in-out_3]">
                        <UserPlus className="size-4" aria-hidden="true" /> Crear mi cuenta
                      </button>
                    </div>
                  )}
                </div>
              )}
              {messages?.map((message) => {
                const own = message.sender === "customer";
                const ui = message.ui_payload;
                const showGallery = message.id === galleryId && categoryPicker;
                const choosingTable = message.id === tableMenuId;
                return (
                  <article key={message.id} data-current-catalog={message.id === catalogMessageId ? "true" : undefined}
                    data-current-table-menu={choosingTable ? "true" : undefined}
                    className={`${showGallery ? "w-full" : choosingTable && ui?.list ? "w-full max-w-lg" : "w-fit max-w-[95%] sm:max-w-[83%]"} rounded-xl px-3 py-2.5 text-sm ${own ? "ml-auto bg-[#244357] text-white" : "border border-stone-200 bg-white"}`}>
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
                    {showGallery && <StorefrontCategoryGallery categories={showGallery.categories} busy={busy} onSelect={selectCategory} />}
                    {message.msg_type === "audio" && <ChatVoiceNote endpoint={media} id={message.id} />}
                    {ui?.documentUrl && /^https?:\/\//.test(ui.documentUrl) && <a href={ui.documentUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-sky-800 underline">{ui.documentFilename || "Abrir documento"}</a>}
                    {ui?.ctaUrl && /^https?:\/\//.test(ui.ctaUrl.url) && <a href={ui.ctaUrl.url} className="mt-2 inline-block text-sm font-semibold text-sky-800 underline">{ui.ctaUrl.label}</a>}
                    {message.id === activeMessage?.id && (
                      <div role={choosingTable ? "group" : undefined} aria-label={choosingTable ? "Seleccionar mesa" : undefined}
                        className={`mt-3 grid gap-2 ${choosingTable && ui?.list ? "grid-cols-2 sm:grid-cols-3" : ""}`}>
                        {ui?.buttons?.filter(({ id }) => activeActionIds.has(id) && !id.startsWith("CARRITO_CANTIDAD_")).map(({ id, title }) => id.startsWith("CARRITO_SUMAR_") ? (
                          <ProductOrderPicker key={id} label={title} busy={busy} currency={currency}
                            options={chat?.selectedProduct?.options} basePrice={chat?.selectedProduct?.price} available={chat?.selectedProduct?.available}
                            onAdd={(quantity, optionIds) => send({ action: id, text: `Agregar ${quantity}`, quantity, optionIds })} />
                        ) : (
                          <button key={id} type="button" disabled={busy} onClick={() => void send({ action: id, text: title })} className="rounded-lg border border-sky-900/20 px-3 py-2 text-left font-semibold text-sky-950 hover:bg-sky-50 disabled:opacity-60">{title}</button>
                        ))}
                        {ui?.list?.rows.filter(({ id }) => activeActionIds.has(id)).map(({ id, title, description }) => {
                          const photo = chat?.catalogPhotos?.[id];
                          return (
                            <div key={id} className="flex min-w-0 items-center rounded-lg border border-stone-200">
                              <button type="button" disabled={busy} onClick={() => void send({ action: id, text: title })}
                                className="min-h-11 min-w-0 flex-1 self-stretch rounded-lg px-3 py-2 text-left [overflow-wrap:anywhere] hover:bg-amber-50 disabled:opacity-60">
                                <span className="block font-semibold">{title}</span>{description && <span className="block text-xs text-slate-600">{description}</span>}
                              </button>
                              {photo && <CatalogThumbnail photo={photo} title={title} onOpen={(src) => setCatalogPreview({ id, title, src, description })} />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
              {typing && (
                <div className="flex w-fit items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs text-slate-600">
                  <span aria-hidden="true" className="flex gap-1">
                    <span className="size-1.5 rounded-full bg-[#244357] motion-safe:animate-bounce [animation-delay:-0.3s]" />
                    <span className="size-1.5 rounded-full bg-[#244357] motion-safe:animate-bounce [animation-delay:-0.15s]" />
                    <span className="size-1.5 rounded-full bg-[#244357] motion-safe:animate-bounce" />
                  </span>
                  Escribiendo…
                </div>
              )}
            </div>
            {orderReview && dismissedReview === orderReview.id && (
              <button type="button" className="mx-3 my-2 min-h-11 rounded-lg border border-sky-300 px-3 text-sm font-semibold text-sky-900 hover:bg-sky-50" onClick={() => setDismissedReview("")}>
                Revisar pedido
              </button>
            )}
            <form onSubmit={submitMessage} onKeyDown={(event) => {
              if (event.key === "Escape" && emojiOpen) setEmojiOpen(false);
            }} className="relative shrink-0 space-y-2 border-t border-stone-200 bg-white p-2 sm:p-3">
              {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
              {receipt && chat?.step === "ESPERANDO_COMPROBANTE" && <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 p-2 text-sm"><span className="truncate">{receipt.name}</span><button type="button" aria-label="Quitar comprobante" onClick={() => setReceipt(null)}><X className="size-4" /></button></div>}
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button type="button" aria-label="Abrir emojis" aria-expanded={emojiOpen} aria-controls="store-emoji-picker" disabled={busy} onClick={() => {
                  unlockSounds();
                  setEmojiOpen((open) => !open);
                }} className={quickAction}>
                  <Smile className="size-5" aria-hidden="true" />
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
                  <button type="button" disabled={busy} onClick={() => receiptInput.current?.click()} aria-label="Adjuntar comprobante" className={quickAction}><Paperclip className="size-5" aria-hidden="true" /></button>
                </>}
                <input ref={messageInput} aria-label="Mensaje" value={draft} maxLength={2000} onClick={unlockSounds} onChange={(event) => setDraft(event.target.value)} placeholder={chat?.step === "CARRITO_CANTIDAD" ? "Escribe la cantidad" : "Escribe un mensaje"} className="min-h-11 min-w-0 flex-1 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-base" />
                {chat?.advisorReady && <VoiceNoteComposer key={mediaIdentity} endpoint={media} disabled={busy || changingHandoff} onSent={() => { void refreshMediaChat(); }} />}
                <button type="submit" aria-label="Enviar" disabled={busy || (!draft.trim() && !(receipt && chat?.step === "ESPERANDO_COMPROBANTE"))} className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#172c3a] text-white hover:bg-[#244357] disabled:opacity-45"><Send className="size-4" aria-hidden="true" /></button>
              </div>
            </form>
          </section>

          <section id="store-orders-panel" aria-labelledby="store-orders" aria-busy={loadingOrders} className={`${panel === "orders" ? "block" : "hidden lg:block"} min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-white p-4 lg:w-[19rem] lg:flex-none lg:rounded-2xl lg:border lg:border-stone-200 lg:shadow-sm`}>
            <h2 id="store-orders" className="mb-3 flex items-center gap-2.5 font-bold"><ReceiptText className="size-5 text-[#244357]" aria-hidden="true" /> Mis pedidos</h2>
            {chat && !chat.orders.length && (
              !demo && !chat.account ? (
                <div className="space-y-2 py-3">
                  <p className="text-sm text-slate-600">Inicia sesión para consultar tus pedidos y facturas.</p>
                  <button type="button" disabled={busy} onClick={() => showAccount("login")} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-amber-300 px-3 text-sm font-semibold hover:bg-amber-200 disabled:opacity-50">
                    <LogIn className="size-4" aria-hidden="true" /> Iniciar sesión
                  </button>
                </div>
              ) : <p className="text-sm text-slate-600">Tus pedidos aparecerán aquí.</p>
            )}
            <ul className="divide-y divide-stone-200">
              {chat?.orders.map((order) => (
                <li key={order.id} className="space-y-1 py-3 text-sm">
                  <a className="font-bold text-sky-900 underline" href={`/pedido/${order.id}`}>{order.is_table_bill ? "Comanda" : "Pedido"} #{order.id.slice(0, 8).toUpperCase()}</a>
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
                    {order.can_cancel && (
                      <a href={`/pedido/${order.id}#corregir-pedido`}
                        className="inline-flex min-h-11 items-center rounded-lg border border-stone-300 px-2.5 text-xs font-semibold text-sky-900 hover:bg-stone-100">
                        Corregir pedido
                      </a>
                    )}
                    {order.digital_access && (
                      <a href={digitalAccessPath(order.digital_access)} target="_blank" rel="noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-slate-900 hover:bg-amber-100">
                        <Download className="size-4" aria-hidden="true" /> {digitalAccessLabel(order.digital_access.kind)}
                      </a>
                    )}
                    {demo && !order.is_table_bill && order.status === "pending" && !order.paid_at && (
                      <button type="button" disabled={busy || loadingOrders} onClick={() => {
                        setPanel("chat");
                        void send({ simulatePayment: order.id });
                      }} className="inline-flex min-h-11 items-center rounded-lg bg-amber-100 px-2.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 disabled:opacity-50">
                        Simular pago
                      </button>
                    )}
                    {order.paid_at && !order.is_table_bill && (
                      <button
                        type="button"
                        onClick={() => setInvoiceOrderId(order.id)}
                        aria-label={`Ver factura del pedido #${order.id.slice(0, 8).toUpperCase()}`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                      >
                        <Eye className="size-4" aria-hidden="true" /> Ver factura
                      </button>
                    )}
                    {!order.is_table_bill && <button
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
                    </button>}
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
      <nav aria-label="Tienda" className="grid shrink-0 auto-cols-fr grid-flow-col gap-1 border-t border-stone-200 bg-white px-2 pt-1.5 pb-[max(.375rem,env(safe-area-inset-bottom))] lg:hidden">
        {storeTabs.map(({ id, label, icon: Icon, section }) => (
          <button key={id} type="button" aria-pressed={panel === id} aria-controls={section} onClick={() => setPanel(id)}
            className="group flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-semibold text-slate-600 hover:bg-stone-50 aria-pressed:text-[#172c3a]">
            <span className="grid h-7 w-12 place-items-center rounded-full group-aria-pressed:bg-amber-200">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className="text-center">{label}</span>
          </button>
        ))}
        {reservationHref && <Link href={reservationHref} className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-center text-xs font-semibold text-slate-600 hover:bg-stone-50">
          <span className="grid h-7 w-12 place-items-center"><CalendarDays className="size-5" aria-hidden="true" /></span>
          Reservar mesa
        </Link>}
      </nav>
      {invoiceOrderId && (
        <InvoicePreviewDialog key={invoiceOrderId} orderId={invoiceOrderId}
          src={`/tienda/${encodeURIComponent(slug)}/facturas/${invoiceOrderId}`} onClose={() => setInvoiceOrderId(null)} />
      )}
      {catalogPreview && (
        <StorefrontDialog title={catalogPreview.title} wide onClose={() => setCatalogPreview(null)}>
          <div className="space-y-3 p-3 sm:p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={catalogPreview.src} alt={catalogPreview.title} className="mx-auto max-h-[62dvh] w-full rounded-lg object-contain" />
            {catalogPreview.description && <p className="text-sm text-slate-700">{catalogPreview.description}</p>}
            {activeActionIds.has(catalogPreview.id) && (
              <button type="button" disabled={busy} onClick={() => {
                setCatalogPreview(null);
                void send({ action: catalogPreview.id, text: catalogPreview.title });
              }} className="min-h-11 w-full rounded-lg bg-[#172c3a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#244357] disabled:opacity-50">
                {catalogPreview.id.startsWith("SERV_") ? "Ver servicio" : "Ver producto"}
              </button>
            )}
          </div>
        </StorefrontDialog>
      )}
      {orderReview && dismissedReview !== orderReview.id && !accountMode && !invoiceOrderId && !catalogPreview && (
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
