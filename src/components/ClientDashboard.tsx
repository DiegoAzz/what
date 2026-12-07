"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CURRENCY_OPTIONS, formatMoney, getCurrencyMeta } from "@/lib/currency";
import { buildModuleDefaults } from "@/lib/templates";
import { demoProductImages } from "@/lib/demo-product-images";
import { digitalDeliveryKinds, legacyDigitalDeliveryKind, maxDigitalFileBytes, maxDigitalFileMB, type DigitalDeliveryKind } from "@/lib/digital-delivery";
import { getMenuCategory, maxMenuCategoryLength, menuCategories, menuCategoryKey } from "@/lib/menu-categories";
import { isLocalFulfillment, orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel } from "@/lib/order-fulfillment";
import { orderItemKey, orderItemOptions } from "@/lib/order-items";
import { maxOptionNameLength, maxProductOptions, type ProductOption } from "@/lib/product-options";
import {
  maxTransferAccountLength,
  paymentMethodLabel,
  transferProviderLabels,
  transferProviders,
  type TransferAccounts,
} from "@/lib/payment-methods";
import { isStorefrontPhone, isTableChatPhone, type StorefrontMessageUi } from "@/lib/storefront-channel";
import { useChatSounds } from "@/lib/chat-sounds";
import { chatReplyDelay } from "@/lib/chat-reply-delay";
import { changeChatHandoff, type ChatHandoffAction } from "@/lib/chat-media-types";
import ChatCallControl from "@/components/ChatCallControl";
import { ChatVoiceNote, VoiceNoteComposer } from "@/components/ChatVoiceNote";
import OrderAlertBanner from "@/components/OrderAlertBanner";
import OrderAttentionList from "@/components/OrderAttentionList";
import OrderObservations from "@/components/OrderObservations";
import InvoicePreviewDialog from "@/components/InvoicePreviewDialog";
import DeleteOrdersDialog from "@/components/DeleteOrdersDialog";
import type { OrderDeletionTarget } from "@/lib/order-deletion";
import { readyTableRoundsLabel, type DashboardOrder as Order, type OrderAttentionCounts, type OrderAttentionGroup, type OrderPagination, type OrderPanelAlerts } from "@/lib/order-attention";
import OrderListFilterForm from "@/components/OrderListFilterForm";
import { defaultOrderListFilters, type OrderListFilters } from "@/lib/order-list-filters";
import OsmLocationPicker from "@/components/OsmLocationPicker";
import OsmRouteModal from "@/components/OsmRouteModal";
import PanelPushControl from "@/components/PanelPushControl";
import RestaurantTables from "@/components/RestaurantTables";
import TableBillsPanel from "@/components/TableBillsPanel";
import SessionIdentity, { type SessionIdentityDetails } from "@/components/SessionIdentity";
import ReservationDashboard from "@/components/ReservationDashboard";
import InvoiceDetailsSettings from "@/components/InvoiceDetailsSettings";
import DeliveryDrivers, { DeliveryDispatch } from "@/components/DeliveryDrivers";
import DigitalProductFields, { emptyDigitalProduct } from "@/components/DigitalProductFields";
import ProductImport from "@/components/ProductImport";
import type { DeliveryDriver } from "@/lib/delivery-drivers";
import type { InvoiceDetails } from "@/lib/invoice-details";
import {
  Package,
  MessageSquare,
  ShoppingCart,
  Sliders,
  Play,
  LogOut,
  Plus,
  Trash2,
  Pause,
  Send,
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  Save,
  Upload,
  FileText,
  Image as ImageIcon,
  Paperclip,
  X,
  Calendar,
  MapPin,
  Copy,
  ExternalLink,
  Users,
  Ellipsis,
  QrCode,
  Search,
  Phone,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
} from "lucide-react";

interface BusinessData {
  id: string;
  name: string;
  slug: string;
  phone_number_id: string | null;
  has_access_token: boolean;
  messaging_provider?: "meta" | "twilio";
  twilio_whatsapp_from?: string | null;
  has_twilio_credentials?: boolean;
  alert_phone: string | null;
  subscription_status: string;
  welcome_message: string;
  faq_text: string;
  human_handoff_text: string;
  currency: string;
  shipping_mode: "fixed" | "on_delivery" | "zones" | "distance";
  shipping_cost: number;
  shipping_zones: string;
  store_lat: number | null;
  store_lng: number | null;
  store_address: string;
  invoice_details: InvoiceDetails;
  price_per_km: number;
  min_shipping_cost: number;
  payment_instructions: string;
  transfer_accounts: TransferAccounts;
  cash_on_delivery_enabled: boolean;
  work_start_hour: number;
  work_end_hour: number;
  slot_interval_minutes: number;
  work_days: string;
  appointment_mode?: "queue" | "slots";
  shop_status?: "open" | "lunch" | "paused" | "closed";
  lunch_enabled?: boolean;
  lunch_start?: string;
  lunch_end?: string;
  closed_dates?: string;
  same_day_only?: boolean;
  barbers_count?: number;
  wompi_enabled?: boolean;
  wompi_public_key?: string;
  has_wompi_integrity_secret?: boolean;
  has_wompi_events_secret?: boolean;
  delivery_tracking_enabled?: boolean;
  enable_digital: boolean;
  enable_physical: boolean;
  enable_appointments: boolean;
  verify_token: string;
}

interface ServiceItem {
  id: string;
  name: string;
  price: string;
  duration_minutes: number;
  short_desc: string;
  long_desc: string;
  image_url: string | null;
  active: boolean;
}

interface AppointmentItem {
  id: string;
  turn_number: number;
  service_name: string;
  service_price: string;
  duration_minutes: number;
  customer_phone: string;
  customer_name: string;
  appointment_date: string;
  appointment_date_str?: string;
  appointment_time: string;
  status: "confirmed" | "serving" | "completed" | "cancelled" | "absent";
  source?: "whatsapp" | "walkin";
}

interface Product {
  id: string;
  name: string;
  type: "digital" | "fisico";
  price: string;
  stock: number;
  track_stock: boolean;
  short_desc: string;
  long_desc: string;
  image_url: string | null;
  delivery_url: string | null;
  delivery_kind: DigitalDeliveryKind | null;
  delivery_filename?: string | null;
  delivery_license: string | null;
  active: boolean;
  menu_category?: string | null;
  order_options?: ProductOption[];
}

type ProductActivation = { kind: "saving"; active: boolean } | { kind: "error"; message: string };

function productSearchText(value: string) {
  return menuCategoryKey(value.replace(/['’]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " "));
}

interface ChatSession {
  id: string;
  phone: string;
  contact_name: string | null;
  step: string;
  bot_paused: boolean;
  advisor_requested_at?: string | null;
  advisor_media_started_at?: string | null;
  incoming_call?: boolean;
  awaiting_reply?: boolean;
  last_interaction: string;
  last_message: string | null;
}

interface ChatMessage {
  id: string;
  direction: "inbound" | "outbound";
  sender: "customer" | "bot" | "human";
  content: string;
  ui_payload?: StorefrontMessageUi;
  msg_type: string;
  created_at: string;
}

function inboxContactName(session: ChatSession) {
  return session.contact_name || (isStorefrontPhone(session.phone) ? "Cliente web" : `+${session.phone.replace(/^\+/, "")}`);
}

function inboxAttentionLabel(session: ChatSession) {
  if (session.incoming_call) return "Llamada entrante";
  if (session.advisor_requested_at) return "Solicitud de asesor";
  return session.awaiting_reply ? "Por responder" : "";
}

function InboxAvatar({ session }: { session: ChatSession }) {
  const initials = inboxContactName(session).split(/\s+/).slice(0, 2).map((part) => part[0]).join("");
  return (
    <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-semibold ${
      isStorefrontPhone(session.phone) ? "bg-sky-900/60 text-sky-200" : "bg-emerald-900/60 text-emerald-200"
    }`}>
      {session.contact_name ? initials.toUpperCase() : <Users className="size-4" />}
    </span>
  );
}

type OrdersView = "attention" | "history";
type OrdersQuery = { page: number; filters: OrderListFilters; view: OrdersView; group: OrderAttentionGroup };
const firstOrderPage: OrderPagination = { page: 1, pages: 1, total: 0, perPage: 10 };
const firstOrdersQuery: OrdersQuery = { page: 1, filters: defaultOrderListFilters, view: "attention", group: "all" };


function OrderReceiptDialog({ order, imageUrl, currency, onClose, onConfirm }: {
  order: Order;
  imageUrl: string;
  currency: string;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  async function confirmPayment() {
    setConfirming(true);
    setError("");
    try {
      if (!await onConfirm()) throw new Error("Pago sin confirmar");
      dialogRef.current?.close();
    } catch {
      setError("No se pudo confirmar el pago. Inténtalo de nuevo.");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="order-receipt-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-white shadow-xl backdrop:bg-black/70 sm:p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="order-receipt-title" className="font-semibold">Comprobante de pago</h2>
          <p className="mt-1 text-sm text-slate-300">
            Pedido #{order.id.slice(0, 8).toUpperCase()} · {formatMoney(order.total, currency)}
          </p>
          {order.payment_method && (
            <p className="mt-1 text-xs text-slate-300">{paymentMethodLabel(order.payment_method, order.transfer_provider, order.fulfillment_mode)}</p>
          )}
        </div>
        <button type="button" aria-label="Cerrar comprobante" onClick={() => dialogRef.current?.close()} className="rounded-lg p-2 hover:bg-slate-800">
          <X className="h-5 w-5" />
        </button>
      </div>
      {imageFailed ? (
        <p role="alert" className="text-sm text-rose-300">No se pudo cargar la imagen del comprobante.</p>
      ) : (
        <a href={imageUrl} target="_blank" rel="noreferrer" aria-label="Abrir comprobante a tamaño completo" className="block rounded-lg bg-slate-950">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt="Comprobante de pago enviado por el cliente" onError={() => setImageFailed(true)} className="mx-auto max-h-[60dvh] max-w-full rounded-lg object-contain" />
        </a>
      )}
      {order.status === "pending" && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={confirmPayment}
            disabled={confirming || imageFailed}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"
          >
            {confirming ? "Confirmando…" : "Confirmar pago"}
          </button>
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        </div>
      )}
    </dialog>
  );
}

interface CustomerItem {
  id: string;
  phone: string;
  cedula: string | null;
  nombre: string | null;
  correo: string | null;
  ciudad: string | null;
  direccion: string | null;
  birth_date: string | null;
  contact_phone: string | null;
  updated_at: string;
}

type BirthdayCustomer = Pick<CustomerItem, "id" | "nombre" | "correo" | "phone" | "contact_phone">;

interface SimReply {
  text: string;
  sendError?: string;
  imageUrl?: string;
  documentUrl?: string;
  documentFilename?: string;
  ctaUrl?: { label: string; url: string };
  buttons?: Array<{ id: string; title: string }>;
  list?: { buttonLabel: string; sectionTitle: string; rows: Array<{ id: string; title: string; description?: string }> };
}

interface SimMsg {
  from: "user" | "bot";
  text: string;
  createdAt?: string;
  imageUrl?: string;
  imageFallback?: string;
  documentUrl?: string;
  documentFilename?: string;
  ctaUrl?: SimReply["ctaUrl"];
  buttons?: SimReply["buttons"];
  list?: SimReply["list"];
}

function formatBogotaTime(iso?: string | null): string {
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

interface SimThreadState {
  messages: SimMsg[];
  step: string;
  pendingOrderId: string | null;
}

const EMPTY_SIM_THREAD: SimThreadState = {
  messages: [],
  step: "INICIO",
  pendingOrderId: null,
};

const SIM_RECEIPT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const SIM_RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

const DEMO_CUSTOMERS = [
  { phone: "573001111111", name: "Cliente 1 (Ana)", shortName: "Ana" },
  { phone: "573002222222", name: "Cliente 2 (Carlos)", shortName: "Carlos" },
  { phone: "573003333333", name: "Cliente 3 (Luisa)", shortName: "Luisa" },
];

function ProductImage({ src, fallback, alt, className }: {
  src?: string | null;
  fallback?: string;
  alt: string;
  className: string;
}) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const source = src && fallback && src.split(/[?#]/, 1)[0].endsWith(fallback) ? fallback : src;
  const imageUrl = [source, fallback].find((url) => url && !failedSources.includes(url));
  if (!imageUrl) return null;

  /* eslint-disable-next-line @next/next/no-img-element */
  return <img src={imageUrl} alt={alt} className={className} onError={() => setFailedSources((prev) => [...prev, imageUrl])} />;
}

function CartQuantityAction({ title, disabled, onAdd }: {
  title: string;
  disabled: boolean;
  onAdd: (quantity: number) => void;
}) {
  const [value, setValue] = useState("1");
  const quantity = Number(value);
  const valid = Number.isSafeInteger(quantity) && quantity >= 1;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled && valid) onAdd(quantity);
      }}
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
    >
      <div className="flex items-center rounded-lg border border-slate-600 bg-slate-900 text-slate-100">
        <button
          type="button"
          aria-label="Restar una unidad"
          disabled={disabled || !valid || quantity <= 1}
          onClick={() => setValue(String(quantity - 1))}
          className="h-8 w-8 rounded-l-lg text-base hover:bg-slate-700 disabled:opacity-40"
        >
          −
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          required
          aria-label="Cantidad"
          value={value}
          disabled={disabled}
          onChange={(event) => setValue(event.target.value)}
          className="h-8 w-14 border-x border-slate-600 bg-transparent text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <button
          type="button"
          aria-label="Sumar una unidad"
          disabled={disabled || quantity >= Number.MAX_SAFE_INTEGER}
          onClick={() => setValue(String(valid ? quantity + 1 : 1))}
          className="h-8 w-8 rounded-r-lg text-base hover:bg-slate-700 disabled:opacity-40"
        >
          +
        </button>
      </div>
      <button
        type="submit"
        disabled={disabled || !valid}
        className="flex-1 rounded-lg bg-emerald-500/15 px-3 py-2 font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40"
      >
        {title}
      </button>
    </form>
  );
}

type SettingsForm = "funnel" | "schedule";
type SettingsSave = { form: SettingsForm } & (
  { kind: "saving" } | { kind: "saved"; edited: boolean } | { kind: "error"; message: string }
);

function SettingsSaveControls({ form, save, label }: { form: SettingsForm; save: SettingsSave | null; label: string }) {
  const feedback = save?.form === form ? save : null;
  const saving = feedback?.kind === "saving";
  const Icon = saving ? LoaderCircle : Save;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="submit"
        disabled={save?.kind === "saving"}
        className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-400 px-4 py-2 font-semibold text-slate-950 shadow-sm shadow-emerald-950/50 outline-offset-4 transition-colors hover:bg-emerald-300 focus-visible:outline-2 focus-visible:outline-emerald-300 disabled:cursor-wait disabled:bg-emerald-900 disabled:text-emerald-100"
      >
        <Icon aria-hidden="true" className={`size-4 ${saving ? "motion-safe:animate-spin" : ""}`} />
        {saving ? "Guardando…" : label}
      </button>
      <div role="status" aria-atomic="true">
        {saving && <span className="sr-only">Guardando la configuración.</span>}
        {feedback?.kind === "saved" && (
          <span className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/60 px-3 py-2 font-semibold text-emerald-200 motion-safe:animate-[settings-save-enter_220ms_ease-out_both]">
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-emerald-400" />
            {feedback.edited ? "Guardado. Tienes cambios nuevos por guardar." : form === "schedule" ? "Horario guardado" : "Configuración guardada"}
          </span>
        )}
      </div>
      {feedback?.kind === "error" && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/55 px-3 py-2 font-medium text-rose-200 motion-safe:animate-[settings-save-enter_220ms_ease-out_both]">
          <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-rose-300" />
          {feedback.message}
        </p>
      )}
    </div>
  );
}

export default function ClientDashboard({
  businessId,
  isSuperAdmin,
  identity,
  initialTab,
  initialInboxSession,
  initialOrderId,
  initialBillView,
}: {
  businessId?: string;
  isSuperAdmin: boolean;
  identity: SessionIdentityDetails;
  initialTab: "products" | "orders" | "inbox";
  initialInboxSession: string;
  initialOrderId: string;
  initialBillView: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<
    "products" | "services" | "funnel" | "inbox" | "orders" | "tables" | "reservations" | "customers" | "sim"
  >(initialTab);
  const [biz, setBiz] = useState<BusinessData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const productListRequest = useRef(0);
  const activationRequests = useRef(new Set<string>());
  const [productActivations, setProductActivations] = useState<Record<string, ProductActivation>>({});
  const [productSearch, setProductSearch] = useState("");
  const [productCategory, setProductCategory] = useState("");
  const productSearchInput = useRef<HTMLInputElement>(null);
  const physicalCatalog = Boolean(biz?.enable_physical);
  const digitalCatalog = Boolean(biz?.enable_digital);
  const { catalogProducts, catalogCategories } = useMemo(() => {
    const categories = new Map<string, string>();
    const entries = products.filter((product) => product.type === "digital" ? digitalCatalog : physicalCatalog).map((product) => {
      const category = product.type === "digital" ? "Productos digitales" : getMenuCategory(product);
      const categoryKey = product.type === "digital" ? "digital" : `fisico:${menuCategoryKey(category)}`;
      if (!categories.has(categoryKey)) categories.set(categoryKey, category);
      return { product, category, categoryKey, searchText: ` ${productSearchText(`${product.name} ${product.short_desc} ${category}`)} ` };
    });
    return { catalogProducts: entries, catalogCategories: [...categories].sort((a, b) => a[1].localeCompare(b[1], "es")) };
  }, [products, digitalCatalog, physicalCatalog]);
  const [showProductImport, setShowProductImport] = useState(false);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [queueInfo, setQueueInfo] = useState<
    Record<string, { ahead: number; estimatedWaitMin: number; estimatedTime: string }>
  >({});
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [birthdays, setBirthdays] = useState<BirthdayCustomer[]>([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [cCedula, setCCedula] = useState("");
  const [cNombre, setCNombre] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cCorreo, setCCorreo] = useState("");
  const [cCiudad, setCCiudad] = useState("");
  const [cDireccion, setCDireccion] = useState("");
  const [cBirthday, setCBirthday] = useState("");

  // Walk-in presencial form
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [walkInServiceId, setWalkInServiceId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState(initialInboxSession);
  const currentInboxSession = useRef(initialInboxSession);
  const [inboxSearch, setInboxSearch] = useState("");
  const [inboxFilter, setInboxFilter] = useState<"all" | "pending" | "human" | "web" | "table">("all");
  const [inboxPending, setInboxPending] = useState(0);
  const inboxRequest = useRef(0);
  const { enabled: inboxSounds, toggle: toggleInboxSounds, unlock: unlockInboxSounds, play: playInboxSound } = useChatSounds("inbox");
  const [inboxExpanded, setInboxExpanded] = useState(false);
  const inboxWorkspace = useRef<HTMLElement>(null);
  const nativeInboxFullscreen = useRef(false);
  const inboxScroll = useRef<HTMLDivElement>(null);
  const inboxStickToBottom = useRef(true);
  const [chatMenu, setChatMenu] = useState<{ sessionId: string; x: number; y: number } | null>(null);
  const chatMenuRef = useRef<HTMLDivElement>(null);
  const chatMenuTrigger = useRef<HTMLElement | null>(null);
  const menuSession = sessions.find((session) => session.id === chatMenu?.sessionId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderPagination, setOrderPagination] = useState(firstOrderPage);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersView, setOrdersView] = useState<OrdersView>(initialOrderId ? "history" : "attention");
  const [showBills, setShowBills] = useState(initialBillView);
  const [billFocus, setBillFocus] = useState({ id: initialBillView ? initialOrderId : "", closed: false });
  const [attentionGroup, setAttentionGroup] = useState<OrderAttentionGroup>("all");
  const [attention, setAttention] = useState<{ counts: OrderAttentionCounts; asOf: string } | null>(null);
  const [ordersError, setOrdersError] = useState("");
  const initialOrderFilters = { ...defaultOrderListFilters, search: initialOrderId };
  const [orderFilterDraft, setOrderFilterDraft] = useState(initialOrderFilters);
  const [ordersFiltered, setOrdersFiltered] = useState(false);
  const [totalOrders, setTotalOrders] = useState(0);
  const orderPage = useRef({ businessId, ...firstOrdersQuery, view: ordersView, filters: initialOrderFilters });
  const historyPage = useRef({ businessId, page: 1, filters: initialOrderFilters });
  const [orderAlerts, setOrderAlerts] = useState<OrderPanelAlerts>({ count: 0, latest: null });
  const [reviewingOrder, setReviewingOrder] = useState<string | null>(null);
  const orderRequest = useRef(0);
  const tableOrdersSeen = useRef<{ businessId: string | undefined; ids: Set<string> } | null>(null);
  const [mapOrder, setMapOrder] = useState<Order | null>(null);
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);
  const [orderDeletion, setOrderDeletion] = useState<OrderDeletionTarget | null>(null);
  const receiptOrder = orders.find((order) => order.id === receiptOrderId);
  const [toast, setToast] = useState("");
  const [storeLinkToCopy, setStoreLinkToCopy] = useState<{ businessId: string; url: string } | null>(null);
  const [humanReply, setHumanReply] = useState("");
  const [inboxSending, setInboxSending] = useState(false);
  const [inboxHandoffBusy, setInboxHandoffBusy] = useState(false);
  const inboxSendingRef = useRef(false);
  const [wompiIntegrityInput, setWompiIntegrityInput] = useState("");
  const [wompiEventsInput, setWompiEventsInput] = useState("");
  const [settingsSave, setSettingsSave] = useState<SettingsSave | null>(null);
  const settingsRequest = useRef<{ edited: boolean } | null>(null);
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);

  // Add / Edit service form
  const [showAddSrv, setShowAddSrv] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [sName, setSName] = useState("");
  const [sPrice, setSPrice] = useState("20000");
  const [sDuration, setSDuration] = useState("30");
  const [sShort, setSShort] = useState("");
  const [sLong, setSLong] = useState("");
  const [sImageUrl, setSImageUrl] = useState("");

  // Add / Edit product form
  const [showAddProd, setShowAddProd] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState<"digital" | "fisico">("digital");
  const [pPrice, setPPrice] = useState("15000");
  const [pStock, setPStock] = useState("10");
  const [pTrackStock, setPTrackStock] = useState(true);
  const stockAtEdit = useRef<number | null>(null);
  const [pShort, setPShort] = useState("");
  const [pCategory, setPCategory] = useState("");
  const [pOptions, setPOptions] = useState<{ id: string; name: string; extra: string }[]>([]);
  const [pLong, setPLong] = useState("");
  const [pImageUrl, setPImageUrl] = useState("");
  const [pDelivery, setPDelivery] = useState(emptyDigitalProduct);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Simulator state (multi-customer threads keyed by phone)
  const [simPhone, setSimPhone] = useState<string>("573001111111");
  const [customSimPhone, setCustomSimPhone] = useState<string>("");
  const [simThreads, setSimThreads] = useState<Record<string, SimThreadState>>({});
  const simMessagesRef = useRef<HTMLDivElement>(null);
  const simReceiptInputRef = useRef<HTMLInputElement>(null);
  const simSendingRef = useRef(false);
  const [simInput, setSimInput] = useState("");
  const [simReceipt, setSimReceipt] = useState<{ phone: string; name: string; imageUrl: string } | null>(null);
  const [simDrawer, setSimDrawer] = useState<SimReply["list"] | null>(null);
  const [simTyping, setSimTyping] = useState(false);

  const qSuffix = businessId ? `?businessId=${encodeURIComponent(businessId)}` : "";

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  }, []);

  const loadProducts = useCallback(async () => {
    const request = ++productListRequest.current;
    const res = await fetch(`/api/client/products${qSuffix}`).catch(() => null);
    if (!res?.ok) return;
    const data = await res.json().catch(() => null);
    if (request === productListRequest.current && data) setProducts(data.products || []);
  }, [qSuffix]);

  const loadInbox = useCallback(async (summary = false) => {
    const sessionId = summary ? "" : currentInboxSession.current;
    const params = new URLSearchParams();
    if (businessId) params.set("businessId", businessId);
    if (summary) params.set("summary", "1");
    if (sessionId) params.set("sessionId", sessionId);
    const requestId = ++inboxRequest.current;
    try {
      const response = await fetch(`/api/client/inbox?${params}`, { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (requestId !== inboxRequest.current) return;
      setInboxPending(data.pendingCount ?? 0);
      if (!summary) {
        setSessions(data.sessions || []);
        if (sessionId && sessionId === currentInboxSession.current) setMessages(data.messages || []);
      }
    } catch {
      // El siguiente intervalo vuelve a consultar los avisos.
    }
  }, [businessId]);

  const loadOrders = useCallback(async (target?: Partial<OrdersQuery>) => {
    const current = orderPage.current;
    const saved = current.businessId === businessId ? current : { ...firstOrdersQuery, view: current.view, group: current.group };
    const { page, filters, view, group } = { ...saved, ...target };
    orderPage.current = { businessId, page, filters, view, group };
    const requestId = ++orderRequest.current;
    const params = new URLSearchParams({ page: String(page) });
    if (view === "attention") {
      params.set("view", "attention");
      params.set("group", group);
    } else {
      for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    }
    if (businessId) params.set("businessId", businessId);
    if (target) {
      setOrdersLoading(true);
      setOrdersError("");
    }
    try {
      const response = await fetch(`/api/client/orders?${params}`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || "No se pudo actualizar la lista de pedidos.");
      }
      const data: {
        orders: Order[];
        pagination: OrderPagination;
        attention?: { counts: OrderAttentionCounts; asOf: string };
        overallTotal: number;
        orderAlerts: OrderPanelAlerts;
        recentTables: { id: string; table_name: string; is_round?: boolean }[];
      } = await response.json();
      if (requestId !== orderRequest.current) return;
      orderPage.current = { businessId, page: data.pagination.page, filters, view, group };
      if (view === "history") {
        historyPage.current = { businessId, page: data.pagination.page, filters };
        setOrdersFiltered(Object.values(filters).some((value) => value.trim()));
      }
      if (data.attention) setAttention(data.attention);
      setOrders(data.orders);
      setOrderPagination(data.pagination);
      setTotalOrders(data.overallTotal);
      setOrderAlerts(data.orderAlerts);
      setOrdersError("");

      const known = tableOrdersSeen.current;
      const latest = data.recentTables;
      tableOrdersSeen.current = { businessId, ids: new Set(latest.map(({ id }) => id)) };
      if (known && known.businessId === businessId) {
        const unseen = latest.filter(({ id }) => !known.ids.has(id));
        if (unseen.length) {
          notify(unseen.length === 1 ? `${unseen[0].is_round ? "Nueva tanda" : "Nuevo pedido"} · ${unseen[0].table_name}` : `${unseen.length} avisos nuevos de mesas`);
          void loadProducts();
        }
      }
    } catch (cause) {
      if (requestId === orderRequest.current) {
        setOrdersError(cause instanceof Error && cause.name === "Error" ? cause.message : "No se pudo actualizar la lista de pedidos.");
      }
    } finally {
      if (requestId === orderRequest.current) setOrdersLoading(false);
    }
  }, [businessId, loadProducts, notify]);

  function selectOrdersView(view: OrdersView) {
    setShowBills(false);
    if (view === ordersView) return;
    setOrdersView(view);
    setOrders([]);
    setOrderPagination(firstOrderPage);
    const history = historyPage.current.businessId === businessId ? historyPage.current : firstOrdersQuery;
    void loadOrders(view === "attention" ? { page: 1, view, group: attentionGroup } : { page: history.page, filters: history.filters, view });
  }

  function selectAttentionGroup(group: OrderAttentionGroup) {
    if (group === attentionGroup) return;
    setAttentionGroup(group);
    setOrders([]);
    setOrderPagination(firstOrderPage);
    void loadOrders({ page: 1, group });
  }

  function ordersDeleted(count: number) {
    if (!orderDeletion) return;
    const removed = orderDeletion.scope === "all"
      ? () => true
      : (id: string | null) => id === orderDeletion.id;
    setOrders((current) => current.filter((order) => !removed(order.id)));
    setReceiptOrderId((id) => removed(id) ? null : id);
    setInvoiceOrderId((id) => removed(id) ? null : id);
    setMapOrder((order) => order && removed(order.id) ? null : order);
    setSimThreads((current) => Object.fromEntries(Object.entries(current).map(([phone, thread]) => [
      phone, thread.pendingOrderId && removed(thread.pendingOrderId) ? { ...thread, pendingOrderId: null, step: "INICIO" } : thread,
    ])));
    setOrderDeletion(null);
    if (orderDeletion.scope === "all") {
      setOrderFilterDraft(defaultOrderListFilters);
      void loadOrders({ page: 1, filters: defaultOrderListFilters });
    } else {
      void loadOrders();
    }
    notify(count === 1 ? "Pedido eliminado" : `${count} pedidos eliminados`);
  }

  function openTableBill(orderId: string, closed = false) {
    setTab("orders");
    setBillFocus({ id: orderId, closed });
    setShowBills(true);
  }

  function openOrderAlert(orderId: string) {
    if (orderAlerts.latest?.id === orderId && orderAlerts.latest.is_table_bill) {
      openTableBill(orderId);
      return;
    }
    const filters = { ...defaultOrderListFilters, search: orderId };
    setTab("orders");
    setShowBills(false);
    setOrdersView("history");
    setOrders([]);
    setOrderPagination(firstOrderPage);
    setOrderFilterDraft(filters);
    void loadOrders({ page: 1, view: "history", filters });
  }

  async function reviewOrderAlert(orderId: string) {
    setReviewingOrder(orderId);
    try {
      const response = await fetch("/api/client/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", orderId, businessId }),
      });
      if (!response.ok) throw new Error("No se pudo marcar el pedido como revisado.");
      await loadOrders();
    } catch (cause) {
      notify(cause instanceof Error && cause.name === "Error" ? cause.message : "No se pudo actualizar el aviso.");
    } finally {
      setReviewingOrder(null);
    }
  }

  const loadServices = useCallback(async () => {
    const res = await fetch(`/api/client/services${qSuffix}`);
    if (res.ok) {
      const data = await res.json();
      setServices(data.services || []);
    }
  }, [qSuffix]);

  const loadAppointments = useCallback(async () => {
    const res = await fetch(`/api/client/appointments${qSuffix}`);
    if (res.ok) {
      const data = await res.json();
      setAppointments(data.appointments || []);
      setQueueInfo(data.queueInfo || {});
    }
  }, [qSuffix]);

  const loadCustomers = useCallback(async () => {
    const res = await fetch(`/api/client/customers${qSuffix}`);
    if (res.ok) {
      const data = await res.json();
      setCustomers(data.customers || []);
      setBirthdays(data.birthdays || []);
    }
  }, [qSuffix]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/client/business${qSuffix}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/client/products${qSuffix}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/client/services${qSuffix}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/client/appointments${qSuffix}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/client/customers${qSuffix}`).then((r) => (r.ok ? r.json() : null)),
    ]).then(([bData, pData, sData, aData, cData]) => {
      if (cancelled) return;
      if (bData?.business) {
        const b = bData.business as BusinessData;
        setBiz(b);
        if (!b.enable_digital && !b.enable_physical && b.enable_appointments) {
          setTab("services");
        }
        if (!b.enable_digital && b.enable_physical) {
          setPType("fisico");
        } else if (b.enable_digital && !b.enable_physical) {
          setPType("digital");
        }
      }
      if (pData) setProducts(pData.products || []);
      if (sData) setServices(sData.services || []);
      if (aData) {
        setAppointments(aData.appointments || []);
        setQueueInfo(aData.queueInfo || {});
      }
      if (cData) {
        setCustomers(cData.customers || []);
        setBirthdays(cData.birthdays || []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [qSuffix]);

  const inboxOpen = tab === "inbox";
  const hasBusiness = Boolean(biz);
  useEffect(() => {
    if (!hasBusiness) return;
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/client/customers${qSuffix}${qSuffix ? "&" : "?"}birthdays=1`, { signal: controller.signal, cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!controller.signal.aborted) setBirthdays(data.birthdays || []);
      } catch {
        // Conserva el último aviso visible si se interrumpe la conexión.
      }
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [hasBusiness, qSuffix]);
  useEffect(() => {
    if (!hasBusiness) return;
    const requests = inboxRequest;
    const refresh = () => { if (!document.hidden) void loadInbox(!inboxOpen); };
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, inboxOpen ? 3500 : 6000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ++requests.current;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [hasBusiness, inboxOpen, selectedSessionId, loadInbox]);

  useEffect(() => {
    if (!hasBusiness || !inboxSounds) return;
    document.addEventListener("pointerdown", unlockInboxSounds);
    document.addEventListener("keydown", unlockInboxSounds);
    return () => {
      document.removeEventListener("pointerdown", unlockInboxSounds);
      document.removeEventListener("keydown", unlockInboxSounds);
    };
  }, [hasBusiness, inboxSounds, unlockInboxSounds]);

  const inboxHasPending = inboxPending > 0;
  const hasPanelAlerts = inboxHasPending || orderAlerts.count > 0;
  useEffect(() => {
    if (!hasPanelAlerts || !inboxSounds) return;
    const remind = () => playInboxSound("received");
    remind();
    const timer = window.setInterval(remind, 30000);
    return () => window.clearInterval(timer);
  }, [hasPanelAlerts, inboxSounds, playInboxSound]);

  useEffect(() => {
    if (tab !== "services") return;
    let cancelled = false;
    const refreshLive = () => {
      fetch(`/api/client/appointments${qSuffix}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          setAppointments(data.appointments || []);
          setQueueInfo(data.queueInfo || {});
        });
    };
    const timer = setInterval(refreshLive, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [tab, qSuffix]);

  const watchOrders = Boolean(biz?.enable_physical || biz?.enable_digital) || tab === "orders";
  useEffect(() => {
    if (!watchOrders) return;
    const requests = orderRequest;
    const refresh = () => { void loadOrders(); };
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("focus", refreshVisible);
    return () => {
      ++requests.current;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      window.removeEventListener("focus", refreshVisible);
    };
  }, [watchOrders, loadOrders]);

  useEffect(() => {
    if (!chatMenu) return;
    chatMenuRef.current?.querySelector("button")?.focus();
    const close = () => setChatMenu(null);
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !chatMenuRef.current?.contains(event.target)) close();
    };
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [chatMenu]);

  useLayoutEffect(() => {
    const scroller = inboxScroll.current;
    if (tab === "inbox" && scroller && inboxStickToBottom.current) scroller.scrollTop = scroller.scrollHeight;
  }, [tab, messages, selectedSessionId, inboxExpanded]);

  useEffect(() => {
    const trackFullscreen = () => {
      if (document.fullscreenElement && document.fullscreenElement === inboxWorkspace.current) {
        nativeInboxFullscreen.current = true;
      } else if (nativeInboxFullscreen.current) {
        nativeInboxFullscreen.current = false;
        setChatMenu(null);
        setInboxExpanded(false);
      }
    };
    document.addEventListener("fullscreenchange", trackFullscreen);
    return () => document.removeEventListener("fullscreenchange", trackFullscreen);
  }, []);

  const exitInboxFullscreen = useCallback(() => {
    setChatMenu(null);
    setInboxExpanded(false);
    if (document.fullscreenElement && document.fullscreenElement === inboxWorkspace.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!inboxExpanded) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      exitInboxFullscreen();
    };
    window.addEventListener("keydown", escape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", escape);
    };
  }, [inboxExpanded, exitInboxFullscreen]);

  async function handleLogout() {
    await fetch("/api/auth/session", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  async function uploadMediaFile(file: File): Promise<string | null> {
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (businessId) fd.append("businessId", businessId);
      const res = await fetch("/api/client/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Error subiendo archivo");
        return null;
      }
      notify("Archivo subido correctamente");
      return data.url as string;
    } catch {
      notify("Error de conexión al subir archivo");
      return null;
    } finally {
      setUploadingFile(false);
    }
  }

  function startEditProduct(p: Product) {
    stockAtEdit.current = p.stock;
    setEditingProductId(p.id);
    setPName(p.name);
    setPType(p.type);
    setPPrice(String(Number(p.price)));
    setPStock(String(p.stock));
    setPTrackStock(p.track_stock);
    setPShort(p.short_desc);
    setPCategory(p.menu_category ?? "");
    setPOptions((p.order_options ?? []).map(({ id, name, extraCents }) => ({ id, name, extra: String(extraCents / 100) })));
    setPLong(p.long_desc);
    setPImageUrl(p.image_url || "");
    setPDelivery({
      kind: p.delivery_kind ?? legacyDigitalDeliveryKind(p.delivery_url),
      source: p.delivery_filename ? "file" : "link",
      url: p.delivery_url ?? "", filename: p.delivery_filename ?? "", file: null, license: p.delivery_license ?? "",
    });
    setShowAddProd(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function addProduct(e: React.FormEvent) {
    e.preventDefault();
    if (savingProduct) return;
    const isEdit = Boolean(editingProductId);
    const file = pType === "digital" && pDelivery.source === "file" ? pDelivery.file : null;
    if (file && file.size > maxDigitalFileBytes) {
      notify(`El archivo de entrega puede pesar hasta ${maxDigitalFileMB} MB`);
      return;
    }
    const product = {
      businessId,
      ...(isEdit ? { id: editingProductId } : {}),
      name: pName,
      type: pType,
      price: Number(pPrice),
      ...(pType === "fisico" && pTrackStock && (!isEdit || Number(pStock) !== stockAtEdit.current)
        ? { stock: Number(pStock), ...(isEdit ? { expectedStock: stockAtEdit.current } : {}) } : {}),
      short_desc: pShort,
      ...(pType === "fisico" ? {
        track_stock: pTrackStock,
        menu_category: pCategory,
        order_options: pOptions.map(({ id, name, extra }) => ({ id, name, extraCents: Math.round(Number(extra) * 100) })),
      } : {}),
      long_desc: pLong,
      image_url: pImageUrl || null,
      ...(pType === "digital" ? {
        delivery_kind: pDelivery.kind,
        delivery_url: pDelivery.source === "link" ? pDelivery.url : null,
        delivery_license: pDelivery.license,
        keep_delivery_asset: pDelivery.source === "file" && Boolean(pDelivery.filename),
      } : {}),
    };
    const form = file ? new FormData() : null;
    if (form && file) {
      form.set("product", JSON.stringify(product));
      form.set("deliveryFile", file);
    }
    setSavingProduct(true);
    try {
      const res = await fetch("/api/client/products", {
        method: isEdit ? "PATCH" : "POST",
        ...(form ? { body: form } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(product) }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        if (res.status === 409 && typeof d?.stock === "number") {
          stockAtEdit.current = d.stock;
          setPStock(String(d.stock));
          void loadProducts();
        }
        notify(d?.error || "Error guardando producto");
        return;
      }
      setShowAddProd(false);
      setEditingProductId(null);
      setPName("");
      setPShort("");
      setPCategory("");
      setPOptions([]);
      setPLong("");
      setPImageUrl("");
      setPDelivery(emptyDigitalProduct);
      notify(isEdit ? "Producto actualizado" : "Producto guardado en catálogo");
      void loadProducts();
    } catch {
      notify("No se pudo guardar el producto. Revisa la conexión e inténtalo de nuevo.");
    } finally {
      setSavingProduct(false);
    }
  }

  async function loadFastFoodDemo() {
    const res = await fetch("/api/client/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, preset: "fastfood" }),
    });
    if (res.ok) {
      const { added } = await res.json();
      notify(added ? `Productos demo agregados: ${added}` : "El menú demo ya está cargado");
      loadProducts();
    }
  }

  async function toggleProduct(id: string, active: boolean) {
    if (activationRequests.current.has(id)) return;
    activationRequests.current.add(id);
    setProductActivations((current) => ({ ...current, [id]: { kind: "saving", active } }));
    try {
      const response = await fetch("/api/client/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, id, active }),
        signal: AbortSignal.timeout(20_000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        const message = response.status === 401 ? "Inicia sesión de nuevo para cambiar el estado."
          : typeof result?.error === "string" && response.status < 500 ? result.error : "No se cambió el estado. Vuelve a intentarlo.";
        setProductActivations((current) => ({ ...current, [id]: { kind: "error", message } }));
        return;
      }
      setProducts((current) => current.map((product) => product.id === id ? { ...product, active } : product));
      setProductActivations((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      void loadProducts();
    } catch {
      const message = "No pudimos confirmar el cambio. Revisa tu conexión e inténtalo de nuevo.";
      setProductActivations((current) => ({ ...current, [id]: { kind: "error", message } }));
    } finally {
      activationRequests.current.delete(id);
    }
  }

  async function deleteProduct(id: string) {
    const sep = qSuffix ? "&" : "?";
    await fetch(`/api/client/products${qSuffix}${sep}id=${id}`, { method: "DELETE" });
    notify("Producto eliminado");
    loadProducts();
  }

  function settingsEdited() {
    if (settingsRequest.current) settingsRequest.current.edited = true;
    setSettingsSave((current) => current?.kind === "saving" ? current : null);
  }

  function showInvalidSettings(form: SettingsForm) {
    if (!settingsRequest.current) {
      setSettingsSave({ form, kind: "error", message: "Corrige el campo resaltado y vuelve a guardar." });
    }
  }

  async function saveFunnel(e: React.FormEvent, form: SettingsForm) {
    e.preventDefault();
    if (!biz || settingsRequest.current) return;
    const attempt = { edited: false };
    settingsRequest.current = attempt;
    setSettingsSave({ form, kind: "saving" });
    const integrity = wompiIntegrityInput.trim();
    const events = wompiEventsInput.trim();
    try {
      const response = await fetch("/api/client/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          businessId,
          name: biz.name,
          welcome_message: biz.welcome_message,
          faq_text: biz.faq_text,
          human_handoff_text: biz.human_handoff_text,
          shipping_mode: biz.shipping_mode,
          shipping_cost: biz.shipping_cost,
          shipping_zones: biz.shipping_zones,
          store_lat: biz.store_lat,
          store_lng: biz.store_lng,
          store_address: biz.store_address,
          price_per_km: biz.price_per_km,
          min_shipping_cost: biz.min_shipping_cost,
          currency: biz.currency,
          alert_phone: biz.alert_phone,
          payment_instructions: biz.payment_instructions,
          transfer_accounts: biz.transfer_accounts,
          cash_on_delivery_enabled: biz.cash_on_delivery_enabled,
          work_start_hour: biz.work_start_hour,
          work_end_hour: biz.work_end_hour,
          slot_interval_minutes: biz.slot_interval_minutes,
          work_days: biz.work_days,
          appointment_mode: biz.appointment_mode || "queue",
          shop_status: biz.shop_status || "open",
          lunch_enabled: Boolean(biz.lunch_enabled),
          lunch_start: biz.lunch_start || "12:30",
          lunch_end: biz.lunch_end || "13:30",
          closed_dates: biz.closed_dates || "",
          same_day_only: Boolean(biz.same_day_only),
          barbers_count: Math.min(20, Math.max(1, Number(biz.barbers_count || 1))),
          wompi_enabled: Boolean(biz.wompi_enabled),
          wompi_public_key: biz.wompi_public_key || "",
          ...(integrity ? { wompi_integrity_secret: integrity } : {}),
          ...(events ? { wompi_events_secret: events } : {}),
          delivery_tracking_enabled: biz.delivery_tracking_enabled ?? true,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        const message = response.status === 401
          ? "Tu sesión ya no está activa. Inicia sesión de nuevo para guardar."
          : response.status >= 400 && response.status < 500 && typeof result?.error === "string"
            ? result.error
            : "No se pudo guardar la configuración. Vuelve a intentarlo.";
        setSettingsSave({ form, kind: "error", message });
        return;
      }
      if (integrity || events) {
        setBiz((current) => current?.id === biz.id ? {
          ...current,
          has_wompi_integrity_secret: current.has_wompi_integrity_secret || Boolean(integrity),
          has_wompi_events_secret: current.has_wompi_events_secret || Boolean(events),
        } : current);
        setWompiIntegrityInput((current) => current === wompiIntegrityInput ? "" : current);
        setWompiEventsInput((current) => current === wompiEventsInput ? "" : current);
      }
      setSettingsSave({ form, kind: "saved", edited: attempt.edited });
    } catch {
      setSettingsSave({ form, kind: "error", message: "No pudimos confirmar el guardado. Revisa tu conexión y vuelve a intentarlo." });
    } finally {
      settingsRequest.current = null;
    }
  }

  async function changeShopStatus(status: "open" | "lunch" | "paused" | "closed") {
    if (!biz) return;
    setBiz({ ...biz, shop_status: status });
    const res = await fetch("/api/client/business", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, shop_status: status }),
    });
    if (res.ok) {
      const labels = {
        open: "Estado: Abierto / Atendiendo",
        lunch: "Estado: En horario de almuerzo",
        paused: "Estado: Pausado temporalmente",
        closed: "Estado: Cerrado por hoy",
      };
      notify(labels[status]);
    }
  }

  function toggleWorkDay(dayNum: number) {
    if (!biz) return;
    const set = new Set(
      (biz.work_days || "")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n))
    );
    if (set.has(dayNum)) set.delete(dayNum);
    else set.add(dayNum);
    const ordered = [1, 2, 3, 4, 5, 6, 0].filter((d) => set.has(d));
    settingsEdited();
    setBiz({ ...biz, work_days: ordered.join(",") });
  }

  function addClosedDateOffset(offsetDays: number) {
    if (!biz) return;
    const bogotaNow = new Date(Date.now() - 5 * 60 * 60 * 1000 + offsetDays * 86400000);
    const dateStr = bogotaNow.toISOString().slice(0, 10);
    const existing = (biz.closed_dates || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!existing.includes(dateStr)) {
      settingsEdited();
      setBiz({ ...biz, closed_dates: [...existing, dateStr].join("\n") });
    }
  }

  function startEditService(s: ServiceItem) {
    setEditingServiceId(s.id);
    setSName(s.name);
    setSPrice(String(Number(s.price)));
    setSDuration(String(s.duration_minutes));
    setSShort(s.short_desc);
    setSLong(s.long_desc);
    setSImageUrl(s.image_url || "");
    setShowAddSrv(true);
  }

  async function saveService(e: React.FormEvent) {
    e.preventDefault();
    const isEdit = Boolean(editingServiceId);
    const res = await fetch("/api/client/services", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        ...(isEdit ? { id: editingServiceId } : {}),
        name: sName,
        price: Number(sPrice),
        duration_minutes: Number(sDuration),
        short_desc: sShort,
        long_desc: sLong,
        image_url: sImageUrl || null,
      }),
    });
    if (!res.ok) {
      const d = await res.json();
      notify(d.error || "Error guardando servicio");
      return;
    }
    setShowAddSrv(false);
    setEditingServiceId(null);
    setSName("");
    setSPrice("20000");
    setSDuration("30");
    setSShort("");
    setSLong("");
    setSImageUrl("");
    notify(isEdit ? "Servicio actualizado" : "Servicio de turno creado");
    loadServices();
  }

  async function loadBarberDemo() {
    const res = await fetch("/api/client/services", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, preset: "barber" }),
    });
    if (res.ok) {
      notify("Servicios demo de barbería/turnos cargados");
      loadServices();
    }
  }

  async function toggleService(s: ServiceItem) {
    await fetch("/api/client/services", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, id: s.id, active: !s.active }),
    });
    loadServices();
  }

  async function deleteService(id: string) {
    const sep = qSuffix ? "&" : "?";
    await fetch(`/api/client/services${qSuffix}${sep}id=${id}`, { method: "DELETE" });
    notify("Servicio eliminado");
    loadServices();
  }

  async function createWalkInTurn(e: React.FormEvent) {
    e.preventDefault();
    const chosenServiceId = walkInServiceId || services.find((s) => s.active)?.id || "";
    if (!chosenServiceId || !walkInName.trim()) {
      notify("Elige un servicio y escribe el nombre del cliente");
      return;
    }
    const res = await fetch("/api/client/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        serviceId: chosenServiceId,
        customerName: walkInName.trim(),
        customerPhone: walkInPhone.trim() || undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error creando turno presencial");
      return;
    }
    setWalkInName("");
    setWalkInPhone("");
    setShowWalkIn(false);
    notify(`Turno presencial #${data.turnNumber} agregado a la fila`);
    loadAppointments();
  }

  async function updateAppointmentStatus(
    appointmentId: string,
    status: "confirmed" | "serving" | "completed" | "cancelled" | "absent",
    advanceNext = false
  ) {
    const res = await fetch("/api/client/appointments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, appointmentId, status, advanceNext }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      notify(
        status === "serving"
          ? "Turno pasado a silla y notificado"
          : status === "absent"
          ? advanceNext
            ? "Cliente marcado ausente y se llamó al siguiente"
            : "Turno marcado como ausente"
          : status === "confirmed"
          ? "Cliente reincorporado a la fila"
          : status === "cancelled"
          ? "Turno cancelado"
          : "Turno completado"
      );
      loadAppointments();
    } else {
      notify(data.error || "No se pudo actualizar el turno");
    }
  }

  async function callNextTurn() {
    const res = await fetch("/api/client/appointments", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, action: "call_next" }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.empty) {
        notify("No hay turnos pendientes para hoy");
      } else {
        notify(`Turno #${data.servingTurn} llamado y avisado por WhatsApp`);
      }
      loadAppointments();
    }
  }

  async function toggleBotPause(session: ChatSession) {
    await fetch("/api/client/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        sessionId: session.id,
        action: "toggle_pause",
        botPaused: !session.bot_paused,
      }),
    });
    loadInbox();
  }

  async function deleteInboxScope(
    payload:
      | { scope: "message"; messageId: string }
      | { scope: "chat" | "hide"; sessionId: string }
      | { scope: "all" }
  ) {
    const confirmMsg =
      payload.scope === "message"
        ? "¿Quitar este mensaje de Inbox?"
        : payload.scope === "chat"
        ? "¿Vaciar los mensajes de esta conversación en Inbox?"
        : payload.scope === "hide"
        ? "¿Eliminar este chat de Inbox? Volverá a aparecer cuando el cliente escriba."
        : "¿Quitar de Inbox todas las conversaciones actuales?";
    if (!window.confirm(confirmMsg)) return;

    const res = await fetch("/api/client/inbox", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ businessId, ...payload }),
    }).catch(() => null);
    if (res?.ok) {
      if (payload.scope === "all") {
        selectInboxChat("");
        notify("Chats limpiados");
      } else if (payload.scope === "chat") {
        if (selectedSessionId === payload.sessionId) setMessages([]);
        notify("Chat vaciado en Inbox");
      } else if (payload.scope === "hide") {
        setSessions((current) => current.filter((s) => s.id !== payload.sessionId));
        if (selectedSessionId === payload.sessionId) {
          selectInboxChat("");
        }
        notify("Chat eliminado de Inbox");
      } else if (payload.scope === "message") {
        setMessages((prev) => prev.filter((m) => m.id !== payload.messageId));
        notify("Mensaje eliminado");
      }
      loadInbox();
    } else {
      notify("No se pudo actualizar el chat.");
    }
  }

  function openChatMenu(sessionId: string, x: number, y: number, trigger: HTMLElement) {
    chatMenuTrigger.current = trigger;
    setChatMenu({
      sessionId,
      x: Math.max(8, Math.min(x, window.innerWidth - 232)),
      y: Math.max(8, Math.min(y, window.innerHeight - 178)),
    });
  }

  function closeChatMenu() {
    setChatMenu(null);
    chatMenuTrigger.current?.focus({ preventScroll: true });
  }

  function selectInboxChat(sessionId: string) {
    if (sessionId === currentInboxSession.current) return;
    currentInboxSession.current = sessionId;
    inboxStickToBottom.current = true;
    setSelectedSessionId(sessionId);
    setMessages([]);
    setHumanReply("");
  }

  function toggleInboxFullscreen() {
    const workspace = inboxWorkspace.current;
    if (!workspace) return;
    setChatMenu(null);
    if (inboxExpanded) {
      exitInboxFullscreen();
      return;
    }
    setInboxExpanded(true);
    if (!document.fullscreenElement && document.fullscreenEnabled && workspace.requestFullscreen) {
      void workspace.requestFullscreen().catch(() => undefined);
    }
  }

  async function sendHumanMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSessionId || !humanReply.trim() || inboxSendingRef.current) return;
    const draft = humanReply;
    inboxSendingRef.current = true;
    setInboxSending(true);
    try {
      const response = await fetch("/api/client/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId, sessionId: selectedSessionId, text: draft }),
      });
      if (!response.ok) throw new Error("Respuesta no enviada");
      setHumanReply((current) => current === draft ? "" : current);
      inboxStickToBottom.current = true;
      await loadInbox();
    } catch {
      notify("No se pudo actualizar la conversación.");
    } finally {
      inboxSendingRef.current = false;
      setInboxSending(false);
    }
  }

  function startEditCustomer(c: CustomerItem) {
    setEditingCustomerId(c.id);
    setCCedula(c.cedula || "");
    setCNombre(c.nombre || "");
    setCPhone(c.contact_phone || (c.phone.startsWith("ced_") || isStorefrontPhone(c.phone) ? "" : c.phone));
    setCCorreo(c.correo || "");
    setCCiudad(c.ciudad || "");
    setCDireccion(c.direccion || "");
    setCBirthday(c.birth_date || "");
    setShowCustomerForm(true);
  }

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    const isEdit = Boolean(editingCustomerId);
    const res = await fetch("/api/client/customers", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        ...(isEdit ? { id: editingCustomerId } : {}),
        cedula: cCedula,
        nombre: cNombre,
        phone: cPhone,
        correo: cCorreo,
        ciudad: cCiudad,
        direccion: cDireccion,
        birth_date: cBirthday,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error || "Error guardando cliente");
      return;
    }
    setShowCustomerForm(false);
    setEditingCustomerId(null);
    setCCedula("");
    setCNombre("");
    setCPhone("");
    setCCorreo("");
    setCCiudad("");
    setCDireccion("");
    setCBirthday("");
    notify(isEdit ? "Cliente actualizado" : "Cliente registrado con su cédula");
    loadCustomers();
  }

  async function deleteCustomer(id: string) {
    if (!window.confirm("¿Eliminar este cliente registrado?")) return;
    const sep = qSuffix ? "&" : "?";
    await fetch(`/api/client/customers${qSuffix}${sep}id=${id}`, { method: "DELETE" });
    notify("Cliente eliminado");
    loadCustomers();
  }

  async function updateOrderStatus(
    orderId: string,
    status: string,
    driverId?: string,
    expectedStatus?: string,
  ) {
    const res = await fetch("/api/client/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId,
        orderId,
        status,
        driverId,
        expectedStatus,
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      notify(data?.error || "No se pudo actualizar el pedido.");
      if (res?.status === 409) void loadOrders();
      return false;
    }

    if (status === "paid") {
      const result: { deliveredMessage?: SimReply; alreadyPaid?: boolean; simulated?: boolean; webOrder?: boolean; receiptDelivery?: "whatsapp" | "storefront" | "manual" | "failed" } = await res.json();
      const { deliveredMessage, alreadyPaid, simulated, webOrder, receiptDelivery } = result;
      const targetPhone = Object.keys(simThreads).find((phone) => simThreads[phone].pendingOrderId === orderId);
      if (targetPhone && deliveredMessage) {
        const confirmation: SimMsg = {
          from: "bot",
          text: deliveredMessage.text,
          createdAt: new Date().toISOString(),
          documentUrl: deliveredMessage.documentUrl,
          documentFilename: deliveredMessage.documentFilename,
        };
        setSimReceipt((receipt) => receipt?.phone === targetPhone ? null : receipt);
        updateSimThread(targetPhone, (thread) => {
          if (thread.pendingOrderId !== orderId) return thread;
          return {
            messages: [...thread.messages, confirmation],
            step: "ENTREGADO",
            pendingOrderId: null,
          };
        });
      }
      notify(
        alreadyPaid ? "El pedido ya no está pendiente"
          : receiptDelivery === "whatsapp" ? "Pago confirmado. WhatsApp aceptó el comprobante."
          : receiptDelivery === "storefront" ? "Pago confirmado. El comprobante está en el chat de la tienda."
          : receiptDelivery === "failed" ? "Pago confirmado. Descarga el PDF en Factura para compartirlo."
          : deliveredMessage?.sendError ? "Pago confirmado. No se pudo enviar el aviso por WhatsApp."
          : webOrder ? "Pago confirmado en la tienda"
          : simulated ? "Pago confirmado en modo prueba"
          : receiptDelivery === "manual" ? "Pago confirmado. El comprobante está en Factura."
          : "Pago confirmado y entrega procesada"
      );
    } else {
      notify(
        status === "preparing"
          ? "Pedido pasado a cocina (cliente notificado)"
          : status === "ready"
          ? "Pedido marcado como listo"
          : status === "on_the_way"
          ? "Despacho actualizado"
          : status === "delivered"
          ? "Pedido completado"
          : "Pedido actualizado"
      );
    }
    void loadProducts();
    await loadOrders();
    return true;
  }

  const activeSimThread = simThreads[simPhone] ?? EMPTY_SIM_THREAD;
  const simMessages = activeSimThread.messages;
  const simStep = activeSimThread.step;
  const awaitingSimReceipt = simStep === "ESPERANDO_COMPROBANTE";
  const activeSimReceipt = awaitingSimReceipt && simReceipt?.phone === simPhone ? simReceipt : null;
  const pendingSimOrderId = activeSimThread.pendingOrderId;
  const activeSimPreset = DEMO_CUSTOMERS.find((c) => c.phone === simPhone);
  const activeSimCustomerName = activeSimPreset?.name || `Cliente (${simPhone.slice(-4)})`;

  useLayoutEffect(() => {
    const viewport = simMessagesRef.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [tab, simPhone, simMessages, simTyping, simStep, activeSimReceipt]);

  const updateSimThread = useCallback((phone: string, updater: (prev: SimThreadState) => SimThreadState) => {
    setSimThreads((prev) => {
      const current = prev[phone] ?? EMPTY_SIM_THREAD;
      const next = updater(current);
      return next === current ? prev : { ...prev, [phone]: next };
    });
  }, []);

  useEffect(() => {
    if (tab !== "sim" || simTyping) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ fromPhone: simPhone });
    if (businessId) params.set("businessId", businessId);
    let syncing = false;
    const syncPaymentConfirmations = async () => {
      if (syncing || simSendingRef.current) return;
      syncing = true;
      try {
        const response = await fetch(`/api/client/simulate?${params}`, { signal: controller.signal });
        if (!response.ok) return;
        const data: {
          currentStep: string;
          pendingOrderId: string | null;
          confirmations: Array<{ text: string; createdAt: string; documentUrl: string | null }>;
        } = await response.json();
        if (controller.signal.aborted || simSendingRef.current) return;
        if (data.currentStep !== "ESPERANDO_COMPROBANTE") {
          setSimReceipt((receipt) => receipt?.phone === simPhone ? null : receipt);
        }
        updateSimThread(simPhone, (thread) => {
          const visible = new Set(thread.messages.filter((message) => message.from === "bot").map((message) => message.text));
          const newMessages: SimMsg[] = [];
          for (const confirmation of data.confirmations) {
            if (visible.has(confirmation.text)) continue;
            visible.add(confirmation.text);
            const documentUrl = confirmation.documentUrl;
            newMessages.push({
              from: "bot",
              text: confirmation.text,
              createdAt: confirmation.createdAt,
              documentUrl: documentUrl && /^https?:\/\//i.test(documentUrl) ? documentUrl : undefined,
            });
          }
          if (newMessages.length === 0 && thread.step === data.currentStep && thread.pendingOrderId === data.pendingOrderId) {
            return thread;
          }
          return {
            messages: newMessages.length
              ? [...thread.messages, ...newMessages].sort((a, b) => Date.parse(a.createdAt ?? "") - Date.parse(b.createdAt ?? ""))
              : thread.messages,
            step: data.currentStep,
            pendingOrderId: data.pendingOrderId,
          };
        });
      } catch {
        // Se vuelve a intentar en la siguiente consulta del simulador.
      } finally {
        syncing = false;
      }
    };
    void syncPaymentConfirmations();
    const timer = setInterval(syncPaymentConfirmations, 4000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [tab, businessId, simPhone, simTyping, updateSimThread]);

  async function sendSim(payload: {
    textBody?: string;
    interactiveId?: string;
    cartQuantity?: number;
    label?: string;
    receiptImageUrl?: string;
    location?: { lat: number; lng: number; address?: string };
    resetSession?: boolean;
  }) {
    if (simSendingRef.current) return;
    simSendingRef.current = true;
    const targetPhone = simPhone;
    const preset = DEMO_CUSTOMERS.find((c) => c.phone === targetPhone);
    const contactName = preset ? preset.shortName : `Cliente ${targetPhone.slice(-4)}`;
    const receiptText = payload.receiptImageUrl
      ? `📸 [Imagen / Comprobante adjunto]${payload.textBody ? ` — ${payload.textBody}` : ""}`
      : undefined;
    const userLabel = payload.label || receiptText || payload.textBody || payload.interactiveId || "";

    const userMessage: SimMsg = {
      from: "user",
      text: userLabel,
      createdAt: new Date().toISOString(),
      imageUrl: payload.receiptImageUrl,
    };
    if (payload.resetSession) {
      updateSimThread(targetPhone, () => ({
        messages: userLabel ? [userMessage] : [],
        step: "INICIO",
        pendingOrderId: null,
      }));
    } else if (userLabel) {
      updateSimThread(targetPhone, (prev) => ({
        ...prev,
        messages: [...prev.messages, userMessage],
      }));
    }

    const typingTimer = setTimeout(() => setSimTyping(true), 250);
    try {
      const res = await fetch("/api/client/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          fromPhone: targetPhone,
          contactName,
          textBody: receiptText ?? payload.textBody,
          interactiveId: payload.interactiveId,
          cartQuantity: payload.cartQuantity,
          location: payload.location,
          resetSession: Boolean(payload.resetSession),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo enviar el mensaje.");
      if (data.currentStep !== "ESPERANDO_COMPROBANTE") {
        setSimReceipt((receipt) => receipt?.phone === targetPhone ? null : receipt);
      }
      const replies: SimReply[] = data.replies || [];
      const selectedProduct = products.find((product) => payload.interactiveId === `PROD_${product.id}`);
      const imageFallback = selectedProduct && demoProductImages.get(selectedProduct.name);
      const fallbackNotice: SimMsg[] =
        replies.length === 0 && data.ignoredReason
          ? [
              {
                from: "bot",
                text: `⏸️ ${data.ignoredReason}. Reactívalo en "Inbox en Vivo" o escribe "hola" / "menu".`,
              },
            ]
          : [];

      const toDeliver: SimMsg[] = [
        ...replies.map((r) => ({
          from: "bot" as const,
          text: r.text,
          imageUrl: r.imageUrl,
          imageFallback: r.buttons?.some(({ id }) => id === "COMPRAR_AHORA" || id.startsWith("CARRITO_SUMAR_"))
            ? imageFallback
            : undefined,
          documentUrl: r.documentUrl,
          documentFilename: r.documentFilename,
          ctaUrl: r.ctaUrl,
          buttons: r.buttons,
          list: r.list,
        })),
        ...fallbackNotice,
      ];

      for (let i = 0; i < toDeliver.length; i++) {
        const item = toDeliver[i];
        await new Promise((resolve) => setTimeout(resolve, chatReplyDelay(item.text)));
        const replyIso = new Date().toISOString();
        updateSimThread(targetPhone, (prev) => ({
          messages: [...prev.messages, { ...item, createdAt: replyIso }],
          step: i === toDeliver.length - 1 ? data.currentStep || prev.step : prev.step,
          pendingOrderId:
            i === toDeliver.length - 1 ? data.pendingOrderId || null : prev.pendingOrderId,
        }));
      }

      if (toDeliver.length === 0) {
        updateSimThread(targetPhone, (prev) => ({
          ...prev,
          step: data.currentStep || prev.step,
          pendingOrderId: data.pendingOrderId || null,
        }));
      }
      loadOrders();
      loadAppointments();
      loadCustomers();
    } catch (error) {
      if (payload.receiptImageUrl) {
        updateSimThread(targetPhone, (prev) => ({
          ...prev,
          messages: prev.messages.filter((message) => message !== userMessage),
        }));
      }
      notify(error instanceof Error ? error.message : "No se pudo enviar el mensaje.");
    } finally {
      clearTimeout(typingTimer);
      simSendingRef.current = false;
      setSimTyping(false);
    }
  }

  async function simulateSimPayment() {
    if (!simSendingRef.current && pendingSimOrderId) {
      await updateOrderStatus(pendingSimOrderId, "paid");
    }
  }

  if (!biz) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Cargando panel del negocio...
      </div>
    );
  }

  const storePath = `/tienda/${encodeURIComponent(biz.slug)}`;
  const activeSession = sessions.find((s) => s.id === selectedSessionId);
  const activeTableChat = activeSession && isTableChatPhone(activeSession.phone);
  const dialNumber = activeSession?.phone.replace(/^\+/, "");
  const inboxMedia = activeSession && isStorefrontPhone(activeSession.phone)
    ? `/api/client/inbox/media?${new URLSearchParams({ businessId: biz.id, sessionId: activeSession.id })}`
    : null;
  const canUseInboxMedia = Boolean(inboxMedia && activeSession?.advisor_media_started_at);
  const waitingForAdvisor = Boolean(inboxMedia && activeSession?.advisor_requested_at);

  async function handleHandoff(endpoint: string, action: ChatHandoffAction) {
    setInboxHandoffBusy(true);
    try {
      await changeChatHandoff(endpoint, action);
      await loadInbox();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "No se pudo actualizar la atención.");
    } finally {
      setInboxHandoffBusy(false);
    }
  }

  const incomingSession = sessions.find((session) => session.incoming_call && session.id !== activeSession?.id);
  const waitingSession = sessions.find((session) => isStorefrontPhone(session.phone) && session.advisor_requested_at && session.id !== activeSession?.id);
  const attentionSession = incomingSession ?? waitingSession
    ?? sessions.find((session) => session.awaiting_reply && session.id !== activeSession?.id);
  const callHref = dialNumber && /^\d{7,15}$/.test(dialNumber) ? `tel:+${dialNumber}` : null;
  const search = inboxSearch.trim().toLocaleLowerCase("es");
  const activeDrivers = drivers.filter(({ active }) => active);
  const catalogCategory = catalogCategories.some(([key]) => key === productCategory) ? productCategory : "";
  const productTerms = productSearchText(productSearch).split(" ").filter(Boolean);
  const filteredCatalog = catalogProducts.filter(({ categoryKey, searchText }) =>
    (!catalogCategory || categoryKey === catalogCategory) &&
    productTerms.every((term) => searchText.includes(term.length === 1 ? ` ${term} ` : term))
  );
  const hasCatalogFilter = Boolean(catalogCategory || productSearch);
  const clearCatalogFilters = () => {
    setProductSearch("");
    setProductCategory("");
    productSearchInput.current?.focus();
  };
  const visibleSessions = sessions.filter((session) => {
    const tableChat = isTableChatPhone(session.phone);
    if (inboxFilter === "pending" && !inboxAttentionLabel(session)) return false;
    if (inboxFilter === "human" && !session.bot_paused && !session.advisor_requested_at) return false;
    if (inboxFilter === "web" && (tableChat || !isStorefrontPhone(session.phone))) return false;
    if (inboxFilter === "table" && !tableChat) return false;
    return !search || [inboxContactName(session), tableChat ? "Mesa · QR" : session.phone, session.last_message].some((value) => value?.toLocaleLowerCase("es").includes(search));
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <header inert={inboxExpanded} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              {isSuperAdmin && (
                <Link
                  href="/admin"
                  className="p-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-300"
                  title="Volver a Super-Admin"
                >
                  <ArrowLeft className="w-4 h-4" />
                </Link>
              )}
              <h1 className="text-lg font-bold">{biz.name}</h1>
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  biz.subscription_status === "active"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                {biz.subscription_status}
              </span>
            </div>
            <div className="text-xs text-slate-400">
              {biz.messaging_provider === "twilio"
                ? biz.has_twilio_credentials
                  ? `Twilio WhatsApp conectado (${biz.twilio_whatsapp_from})`
                  : "Modo prueba local (faltan credenciales Twilio)"
                : biz.phone_number_id && biz.has_access_token
                ? `WhatsApp Cloud API conectado (${biz.phone_number_id})`
                : "Modo prueba local (sin credenciales WhatsApp cargadas aún)"}
            </div>
            <SessionIdentity {...identity} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PanelPushControl key={biz.id} businessId={biz.id} />
            {tab !== "inbox" && (
              <button type="button" aria-pressed={inboxSounds} onClick={toggleInboxSounds}
                className="flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-xs text-slate-200 hover:bg-slate-800">
                {inboxSounds ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />} Sonido de avisos
              </button>
            )}
            <a href={storePath} target="_blank" rel="noreferrer" className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs flex items-center gap-1.5">
              <ExternalLink className="w-4 h-4" /> Abrir tienda
            </a>
            <button
              type="button"
              onClick={async () => {
                const url = new URL(storePath, window.location.origin).href;
                try {
                  await navigator.clipboard.writeText(url);
                  setStoreLinkToCopy(null);
                  notify("Enlace de la tienda copiado.");
                } catch {
                  setStoreLinkToCopy({ businessId: biz.id, url });
                }
              }}
              className="flex min-h-11 items-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 py-2 text-xs text-emerald-300 hover:bg-emerald-500/10"
            >
              <Copy className="size-4" aria-hidden="true" /> Copiar enlace de la tienda
            </button>
            <button
              onClick={handleLogout}
              className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Salir
            </button>
          </div>
          {storeLinkToCopy?.businessId === biz.id && (
            <label className="grid w-full gap-1.5 text-xs text-slate-300">
              Mantén pulsado o selecciona el enlace para copiarlo.
              <input
                type="url"
                aria-label="Enlace público de la tienda"
                readOnly
                value={storeLinkToCopy.url}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-emerald-200"
              />
            </label>
          )}
        </header>

        {toast && !inboxExpanded && (
          <div role="status" className="p-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {/* Navigation Tabs (filtradas según módulos habilitados por Super-Admin) */}
        <nav inert={inboxExpanded} className="flex flex-wrap gap-2">
          {[
            ...(biz.enable_digital || biz.enable_physical
              ? [
                  {
                    id: "products",
                    label: `Productos (${catalogProducts.length})`,
                    icon: Package,
                  },
                ]
              : []),
            ...(biz.enable_appointments
              ? [{ id: "services", label: `Turnos (${services.length} · ${appointments.length})`, icon: Calendar }]
              : []),
            { id: "funnel", label: "Embudo y Config", icon: Sliders },
            { id: "inbox", label: "Inbox en Vivo", icon: MessageSquare },
            ...(biz.enable_digital || biz.enable_physical
              ? [{ id: "orders", label: `Pedidos (${totalOrders})`, icon: ShoppingCart }]
              : []),
            ...(biz.enable_physical ? [{ id: "tables", label: "Mesas y QR", icon: QrCode }, { id: "reservations", label: "Reservas", icon: Calendar }] : []),
            { id: "customers", label: `Clientes (${customers.length})`, icon: Users },
            { id: "sim", label: "Probar mi Bot", icon: Play },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as typeof tab)}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 cursor-pointer transition ${
                  active
                    ? "bg-emerald-500 text-slate-950 font-semibold"
                    : "bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
                {item.id === "orders" && orderAlerts.count > 0 && (
                  <span className="flex items-center gap-1 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-950"
                    aria-label={orderAlerts.count === 1 ? "1 pedido nuevo" : `${orderAlerts.count} pedidos nuevos`}>
                    <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-amber-800 motion-reduce:animate-none" />{orderAlerts.count}
                  </span>
                )}
                {item.id === "inbox" && inboxHasPending && (
                  <span className="flex items-center gap-1 rounded-full bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-950" aria-label={`${inboxPending} por atender`}>
                    <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-amber-800 motion-reduce:animate-none" />{inboxPending}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {orderAlerts.latest && tab !== "inbox" && (
          <OrderAlertBanner alert={orderAlerts.latest} count={orderAlerts.count} busy={Boolean(reviewingOrder)}
            onOpen={openOrderAlert} onReview={reviewOrderAlert} />
        )}
        {birthdays.length > 0 && tab !== "customers" && !inboxExpanded && (
          <section aria-label="Aviso de cumpleaños" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-100">
            <p><strong>Cumpleaños hoy</strong> · {birthdays.length} {birthdays.length === 1 ? "cliente" : "clientes"}</p>
            <button type="button" onClick={() => setTab("customers")} className="min-h-10 rounded-lg border border-amber-500/50 px-3 font-semibold text-amber-200">Ver en Clientes</button>
          </section>
        )}

        {tab === "tables" && biz.enable_physical && <RestaurantTables key={biz.id} businessId={businessId} />}
        {tab === "reservations" && biz.enable_physical && <ReservationDashboard key={biz.id} businessId={biz.id} slug={biz.slug} />}

        {/* TAB 1: PRODUCTS */}
        {tab === "products" && (biz.enable_digital || biz.enable_physical) && (
          <div className="space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h2 className="text-sm font-semibold">
                {biz.enable_digital && biz.enable_physical
                  ? "Catálogo Digital y Físico"
                  : biz.enable_physical
                  ? "Catálogo de Productos"
                  : "Catálogo de Productos Digitales"}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {biz.enable_physical && (
                  <button type="button" aria-expanded={showProductImport} onClick={() => setShowProductImport(value => !value)}
                    className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-medium text-xs cursor-pointer">
                    Importar productos
                  </button>
                )}
                {biz.enable_physical && (
                  <button
                    onClick={loadFastFoodDemo}
                    className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-medium text-xs cursor-pointer"
                  >
                    🍔 Cargar Demo Comidas Rápidas
                  </button>
                )}
                <button
                  onClick={() => {
                    setPOptions([]);
                    setPTrackStock(true);
                    setPStock("10");
                    if (showAddProd && editingProductId) {
                      setEditingProductId(null);
                      setPName("");
                      setPShort("");
                      setPCategory("");
                      setPLong("");
                      setPImageUrl("");
                      setPDelivery(emptyDigitalProduct);
                    } else {
                      setEditingProductId(null);
                      setShowAddProd((v) => !v);
                    }
                  }}
                  disabled={savingProduct}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  Agregar Producto
                </button>
              </div>
            </div>

            {biz.enable_physical && showProductImport && (
              <ProductImport key={biz.id} businessId={biz.id} currency={biz.currency} onImported={() => void loadProducts()} />
            )}

            {showAddProd && (
              <form
                onSubmit={addProduct}
                className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 space-y-3 text-xs"
              >
                <div className="font-semibold text-sm text-white">
                  {editingProductId ? `Editar Producto: ${pName}` : "Nuevo Producto"}
                </div>
                <div className="grid md:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="product-name" className="block text-slate-400 mb-1">Nombre *</label>
                    <input
                      id="product-name"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="product-type" className="block text-slate-400 mb-1">Tipo *</label>
                    <select
                      id="product-type"
                      value={pType}
                      onChange={(e) => setPType(e.target.value as "digital" | "fisico")}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    >
                      {biz.enable_digital && <option value="digital">Digital (entrega auto)</option>}
                      {biz.enable_physical && <option value="fisico">Físico (con envío)</option>}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Precio ({biz.currency}) *</label>
                    <input
                      type="number"
                      step={getCurrencyMeta(biz.currency).step}
                      required
                      value={pPrice}
                      onChange={(e) => setPPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  {pType === "fisico" && (
                    <div>
                      <label htmlFor="product-stock-mode" className="block text-slate-400 mb-1">Disponibilidad</label>
                      <select id="product-stock-mode" value={pTrackStock ? "stock" : "preparation"}
                        onChange={event => setPTrackStock(event.target.value === "stock")}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700">
                        <option value="stock">Con inventario</option>
                        <option value="preparation">Por preparación</option>
                      </select>
                    </div>
                  )}
                  {pType === "fisico" && pTrackStock && (
                    <div>
                      <label htmlFor="product-stock" className="block text-slate-400 mb-1">Stock</label>
                      <input
                        id="product-stock"
                        type="number"
                        min={0}
                        step={1}
                        value={pStock}
                        onChange={(e) => setPStock(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                      />
                    </div>
                  )}
                </div>
                {pType === "digital" && <DigitalProductFields value={pDelivery} onChange={setPDelivery} />}
                {pType === "fisico" && (
                  <div className="space-y-1">
                    <label htmlFor="product-menu-category" className="block text-slate-400">Categoría del menú QR</label>
                    <input
                      id="product-menu-category"
                      list="product-menu-categories"
                      maxLength={maxMenuCategoryLength}
                      value={pCategory}
                      onChange={(event) => setPCategory(event.target.value)}
                      placeholder={`Automática · ${getMenuCategory({ name: pName, short_desc: pShort })}`}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 sm:max-w-sm"
                    />
                    <datalist id="product-menu-categories">
                      {[...new Map([
                        ...products.filter((product) => product.menu_category).map(getMenuCategory),
                        ...menuCategories,
                      ].map((category) => [menuCategoryKey(category), category])).values()].map((category) => (
                        <option key={category} value={category} />
                      ))}
                    </datalist>
                    <p className="text-slate-400">Elige una sugerencia o escribe el nombre de una categoría nueva.</p>
                  </div>
                )}
                {pType === "fisico" && (
                  <fieldset className="space-y-2 rounded-xl border border-slate-700 px-3 pb-3">
                    <legend className="px-1 font-semibold text-slate-200">Opciones del producto</legend>
                    <p className="text-slate-400">El cliente puede elegirlas en la tienda o en el menú QR. Usa 0 para una opción gratis.</p>
                    {pOptions.map(({ id, name, extra }) => (
                      <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
                        <label className="col-span-2 block text-slate-400 sm:col-span-1">
                          Nombre de la opción
                          <input required maxLength={maxOptionNameLength} value={name} placeholder="Ej. Piña extra"
                            onChange={(event) => setPOptions(pOptions.map((option) => option.id === id ? { ...option, name: event.target.value } : option))}
                            className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-white" />
                        </label>
                        <label className="block text-slate-400">
                          Precio adicional ({biz.currency})
                          <input required type="number" min="0" step={getCurrencyMeta(biz.currency).decimals ? "0.01" : "1"} value={extra}
                            onChange={(event) => setPOptions(pOptions.map((option) => option.id === id ? { ...option, extra: event.target.value } : option))}
                            className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-white" />
                        </label>
                        <button type="button" onClick={() => setPOptions(pOptions.filter((option) => option.id !== id))}
                          aria-label={`Quitar opción ${name || "nueva"}`} className="self-end rounded-lg border border-slate-700 px-2 py-2 text-rose-300">Quitar</button>
                      </div>
                    ))}
                    <button type="button" disabled={pOptions.length >= maxProductOptions}
                      onClick={() => setPOptions([...pOptions, { id: crypto.randomUUID(), name: "", extra: "0" }])}
                      className="rounded-lg border border-slate-700 px-3 py-2 font-medium text-emerald-300 disabled:opacity-50">Agregar opción</button>
                  </fieldset>
                )}
                <div>
                  <label className="block text-slate-400 mb-1">
                    Foto del producto (opcional · se envía por WhatsApp al elegir el producto)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={pImageUrl}
                      onChange={(e) => setPImageUrl(e.target.value)}
                      placeholder="https://... o sube JPG/PNG/WEBP →"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                    <label className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 cursor-pointer flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{uploadingFile ? "Subiendo..." : "Subir foto"}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const url = await uploadMediaFile(f);
                          if (url) setPImageUrl(url);
                        }}
                      />
                    </label>
                  </div>
                </div>
                <div>
                  <label htmlFor="product-short-description" className="block text-slate-400 mb-1">
                    Descripción corta para menú WhatsApp (máx 72 caracteres) *
                  </label>
                  <input
                    id="product-short-description"
                    required
                    maxLength={72}
                    value={pShort}
                    onChange={(e) => setPShort(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="product-description" className="block text-slate-400 mb-1">Descripción completa (Pitch) *</label>
                  <textarea
                    id="product-description"
                    required
                    rows={2}
                    value={pLong}
                    onChange={(e) => setPLong(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingProduct}
                    onClick={() => {
                      setShowAddProd(false);
                      setEditingProductId(null);
                      setPDelivery(emptyDigitalProduct);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct}
                    className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingProduct ? "Guardando…" : editingProductId ? "Actualizar Producto" : "Guardar"}
                  </button>
                </div>
              </form>
            )}

            <div role="search" aria-label="Buscar y filtrar productos" className="sticky top-2 z-10 space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-3 shadow-md shadow-slate-950/30">
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative min-w-0 flex-1 basis-full sm:basis-44">
                  <span className="sr-only">Buscar productos</span>
                  <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-slate-400" />
                  <input
                    ref={productSearchInput}
                    type="search"
                    value={productSearch}
                    onChange={(event) => setProductSearch(event.target.value)}
                    placeholder="Buscar por nombre o descripción"
                    className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-base placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none sm:text-sm"
                  />
                </label>
                {catalogCategories.length > 1 && (
                  <label className="min-w-0 flex-1 sm:max-w-56">
                    <span className="sr-only">Categoría de productos</span>
                    <select
                      value={catalogCategory}
                      onChange={(event) => setProductCategory(event.target.value)}
                      className="min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base text-slate-200 focus:border-emerald-400 focus:outline-none sm:text-sm"
                    >
                      <option value="">Todas las categorías</option>
                      {catalogCategories.map(([key, category]) => <option key={key} value={key}>{category}</option>)}
                    </select>
                  </label>
                )}
                {hasCatalogFilter && (
                  <button type="button" onClick={clearCatalogFilters}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-sm text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-300">
                    <X aria-hidden="true" className="size-4" /> Limpiar
                  </button>
                )}
              </div>
              <p role="status" className="text-xs text-slate-400">
                {hasCatalogFilter ? `${filteredCatalog.length} de ${catalogProducts.length} productos` : `${catalogProducts.length} ${catalogProducts.length === 1 ? "producto" : "productos"}`}
              </p>
            </div>

            <section aria-label="Resultados del catálogo" className="grid gap-3 md:grid-cols-2">
              {!filteredCatalog.length && (
                <p className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-300 md:col-span-2">
                  {hasCatalogFilter ? "No encontramos productos con esa búsqueda o categoría." : "Aún no hay productos en el catálogo."}
                </p>
              )}
              {filteredCatalog.map(({ product: p, category }) => {
                const activation = productActivations[p.id];
                const saving = activation?.kind === "saving";
                const checked = saving ? activation.active : p.active;
                return <div key={p.id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs">
                  <div className={`flex items-start justify-between gap-3 ${p.active ? "" : "opacity-60"}`}>
                    <div className="flex items-start gap-3 min-w-0">
                      <ProductImage
                        src={p.image_url}
                        fallback={demoProductImages.get(p.name)}
                        alt={p.name}
                        className="w-14 h-14 rounded-lg object-cover border border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded font-medium mr-2 ${
                            p.type === "digital"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : "bg-sky-500/15 text-sky-300"
                          }`}
                        >
                          {p.type}
                        </span>
                        <span className="font-semibold text-sm text-white">{p.name}</span>
                        <p className="text-slate-400 mt-1">{p.short_desc}</p>
                      </div>
                    </div>
                    <span className="font-bold text-emerald-400 shrink-0">{formatMoney(p.price, biz.currency)}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                    <span className="text-slate-400 truncate max-w-[230px]">
                      {p.type === "digital"
                        ? `Entrega: ${p.delivery_kind || p.delivery_url ? digitalDeliveryKinds[p.delivery_kind ?? legacyDigitalDeliveryKind(p.delivery_url)] : "Sin configurar"}`
                        : `${p.track_stock ? `Stock: ${p.stock}` : "Por preparación"} · ${category}`}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md font-medium has-[:disabled]:cursor-wait ${checked ? "text-emerald-300" : "text-slate-300"}`}>
                        <input
                          type="checkbox"
                          aria-label={`Producto activo: ${p.name}`}
                          checked={checked}
                          disabled={saving}
                          onChange={(event) => void toggleProduct(p.id, event.currentTarget.checked)}
                          className="size-4 shrink-0 cursor-pointer accent-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 disabled:cursor-wait"
                        />
                        <span aria-live="polite" className="inline-flex items-center gap-1">
                          {saving && <LoaderCircle aria-hidden="true" className="size-3 motion-safe:animate-spin" />}
                          {saving ? "Guardando…" : checked ? "Activo" : "Inactivo"}
                        </span>
                      </label>
                      <button
                        type="button"
                        disabled={savingProduct}
                        onClick={() => startEditProduct(p)}
                        className="text-slate-200 hover:text-white hover:underline cursor-pointer font-medium"
                      >
                        Editar
                      </button>
                      <label className="text-sky-300 hover:underline cursor-pointer">
                        {p.image_url ? "Cambiar foto" : "+ Foto"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const url = await uploadMediaFile(f);
                            if (!url) return;
                            await fetch("/api/client/products", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ businessId, id: p.id, image_url: url }),
                            });
                            loadProducts();
                          }}
                        />
                      </label>
                      <button
                        onClick={() => deleteProduct(p.id)}
                        className="text-red-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {activation?.kind === "error" && (
                    <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-950/40 p-2 text-rose-200">
                      <CircleAlert aria-hidden="true" className="size-4 shrink-0" /> {activation.message}
                    </p>
                  )}
                </div>;
              })}
            </section>
          </div>
        )}

        {/* TAB 1.5: SERVICES & APPOINTMENTS */}
        {tab === "services" && biz.enable_appointments && (
          <div className="space-y-6">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div>
                <h2 className="text-sm font-semibold">Servicios con Reserva de Turnos por WhatsApp</h2>
                <p className="text-xs text-slate-400">
                  Cuando agregues al menos 1 servicio activo, el chatbot habilitará automáticamente la opción &ldquo;📅 Agendar Turno&rdquo;.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadBarberDemo}
                  className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-medium text-xs cursor-pointer"
                >
                  ✂️ Cargar Demo Barbería
                </button>
                <button
                  onClick={() => {
                    if (showAddSrv && !editingServiceId) {
                      setShowAddSrv(false);
                    } else {
                      setEditingServiceId(null);
                      setSName("");
                      setSPrice("20000");
                      setSDuration("30");
                      setSShort("");
                      setSLong("");
                      setSImageUrl("");
                      setShowAddSrv(true);
                    }
                  }}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo Servicio
                </button>
              </div>
            </div>

            {showAddSrv && (
              <form
                onSubmit={saveService}
                className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 space-y-3 text-xs"
              >
                <div className="font-semibold text-sm text-white">
                  {editingServiceId ? "Editar Servicio" : "Nuevo Servicio"}
                </div>
                <div className="grid md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Nombre del servicio *</label>
                    <input
                      required
                      value={sName}
                      onChange={(e) => setSName(e.target.value)}
                      placeholder="Ej. Corte de Cabello"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Precio ({biz.currency}) *</label>
                    <input
                      type="number"
                      step={getCurrencyMeta(biz.currency).step}
                      required
                      value={sPrice}
                      onChange={(e) => setSPrice(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Duración (minutos) *</label>
                    <input
                      type="number"
                      min={10}
                      step={5}
                      required
                      value={sDuration}
                      onChange={(e) => setSDuration(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Descripción corta (máx 72 chars) *</label>
                  <input
                    required
                    maxLength={72}
                    value={sShort}
                    onChange={(e) => setSShort(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Detalle del servicio *</label>
                  <textarea
                    required
                    rows={2}
                    value={sLong}
                    onChange={(e) => setSLong(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={sImageUrl}
                    onChange={(e) => setSImageUrl(e.target.value)}
                    placeholder="Foto opcional URL o sube imagen →"
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                  <label className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 cursor-pointer flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{uploadingFile ? "Subiendo..." : "Subir foto"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const url = await uploadMediaFile(f);
                        if (url) setSImageUrl(url);
                      }}
                    />
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddSrv(false);
                      setEditingServiceId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                  >
                    {editingServiceId ? "Actualizar Servicio" : "Guardar Servicio"}
                  </button>
                </div>
              </form>
            )}

            <div className="grid md:grid-cols-2 gap-3">
              {services.map((s) => (
                <div
                  key={s.id}
                  className={`bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2 text-xs ${
                    s.active ? "" : "opacity-55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {s.image_url && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={s.image_url}
                          alt={s.name}
                          className="w-14 h-14 rounded-lg object-cover border border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <span className="px-2 py-0.5 rounded font-medium mr-2 bg-purple-500/15 text-purple-300">
                          {s.duration_minutes} min
                        </span>
                        <span className="font-semibold text-sm text-white">{s.name}</span>
                        <p className="text-slate-400 mt-1">{s.short_desc}</p>
                      </div>
                    </div>
                    <span className="font-bold text-emerald-400 shrink-0">
                      {formatMoney(s.price, biz.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                    <button
                      onClick={() => startEditService(s)}
                      className="text-sky-400 hover:underline cursor-pointer"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => toggleService(s)}
                      className="text-emerald-400 hover:underline cursor-pointer"
                    >
                      {s.active ? "Desactivar" : "Activar"}
                    </button>
                    <button
                      onClick={() => deleteService(s.id)}
                      className="text-red-400 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Schedule Config */}
            <form
              onSubmit={(event) => saveFunnel(event, "schedule")}
              onChange={settingsEdited}
              onInvalid={() => showInvalidSettings("schedule")}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-sm">Configuración de Barbería / Agenda y Horarios</div>
                <span className="text-slate-400">Hora Colombia (UTC-5)</span>
              </div>

              <div className="grid md:grid-cols-5 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-slate-400 mb-1">Modo de turnos</label>
                  <select
                    value={biz.appointment_mode || "queue"}
                    onChange={(e) =>
                      setBiz({ ...biz, appointment_mode: e.target.value as "queue" | "slots" })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  >
                    <option value="queue">
                      ✂️ Orden de llegada / Cola (Barbería — calcula espera según 30/45 min)
                    </option>
                    <option value="slots">
                      📅 Citas por hora exacta (Peluquería / Consultorio)
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Barberos / Sillas (1-20)</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={biz.barbers_count ?? 1}
                    onChange={(e) =>
                      setBiz({
                        ...biz,
                        barbers_count: Math.min(20, Math.max(1, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Hora apertura (0-23)</label>
                  <input
                    type="number"
                    min={0}
                    max={22}
                    value={biz.work_start_hour}
                    onChange={(e) => setBiz({ ...biz, work_start_hour: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Hora cierre (1-23)</label>
                  <input
                    type="number"
                    min={1}
                    max={23}
                    value={biz.work_end_hour}
                    onChange={(e) => setBiz({ ...biz, work_end_hour: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
              </div>

              {/* Working Days Checkboxes */}
              <div className="space-y-1.5">
                <label className="block text-slate-400">Días en que abre el local:</label>
                <div className="flex flex-wrap gap-2">
                  {[
                    { num: 1, label: "Lun" },
                    { num: 2, label: "Mar" },
                    { num: 3, label: "Mié" },
                    { num: 4, label: "Jue" },
                    { num: 5, label: "Vie" },
                    { num: 6, label: "Sáb" },
                    { num: 0, label: "Dom" },
                  ].map((d) => {
                    const activeDays = new Set(
                      (biz.work_days || "")
                        .split(",")
                        .map((s) => Number(s.trim()))
                        .filter((n) => !Number.isNaN(n))
                    );
                    const checked = activeDays.has(d.num);
                    return (
                      <button
                        key={d.num}
                        type="button"
                        onClick={() => toggleWorkDay(d.num)}
                        className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                          checked
                            ? "bg-emerald-500 text-slate-950 border-emerald-400 font-semibold"
                            : "bg-slate-950 text-slate-400 border-slate-700 hover:border-slate-500"
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Lunch & Closed dates */}
              <div className="grid md:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                <div className="space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(biz.same_day_only)}
                      onChange={(e) => setBiz({ ...biz, same_day_only: e.target.checked })}
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>📌 Solo permitir turnos para HOY (mismo día dentro de mi horario)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-200">
                    <input
                      type="checkbox"
                      checked={Boolean(biz.lunch_enabled)}
                      onChange={(e) => setBiz({ ...biz, lunch_enabled: e.target.checked })}
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>🍽️ Bloquear / pausar franja fija de almuerzo</span>
                  </label>
                  {biz.lunch_enabled && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-400 mb-1">Inicio almuerzo</label>
                        <input
                          type="time"
                          value={biz.lunch_start || "12:30"}
                          onChange={(e) => setBiz({ ...biz, lunch_start: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">Fin almuerzo</label>
                        <input
                          type="time"
                          value={biz.lunch_end || "13:30"}
                          onChange={(e) => setBiz({ ...biz, lunch_end: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700"
                        />
                      </div>
                    </div>
                  )}
                  {(biz.appointment_mode || "queue") === "slots" && (
                    <div>
                      <label className="block text-slate-400 mb-1">Intervalo entre citas</label>
                      <select
                        value={biz.slot_interval_minutes}
                        onChange={(e) =>
                          setBiz({ ...biz, slot_interval_minutes: Number(e.target.value) })
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700"
                      >
                        <option value={30}>Cada 30 minutos</option>
                        <option value={45}>Cada 45 minutos</option>
                        <option value={60}>Cada 60 minutos</option>
                        <option value={90}>Cada 90 minutos</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-slate-400">
                      Fechas específicas que NO abres (YYYY-MM-DD, una por línea):
                    </label>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => addClosedDateOffset(0)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 cursor-pointer"
                      >
                        + Hoy
                      </button>
                      <button
                        type="button"
                        onClick={() => addClosedDateOffset(1)}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
                      >
                        + Mañana
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={biz.closed_dates || ""}
                    onChange={(e) => setBiz({ ...biz, closed_dates: e.target.value })}
                    placeholder={"2026-12-25\n2027-01-01"}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                  />
                </div>
              </div>

              <SettingsSaveControls form="schedule" save={settingsSave} label="Guardar horario de turnos" />
            </form>

            {/* Control de Turno en Vivo + Estado + Walk-in */}
            <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-semibold text-emerald-400 uppercase tracking-wider">
                    Control de Turnos en Vivo (Hoy) ·{" "}
                    {Math.max(1, Number(biz.barbers_count || 1))}{" "}
                    {Math.max(1, Number(biz.barbers_count || 1)) === 1 ? "barbero" : "barberos"}
                  </div>
                  {(() => {
                    const servingList = appointments.filter((a) => a.status === "serving");
                    const chairsCount = Math.max(1, Number(biz.barbers_count || 1));
                    return servingList.length > 0 ? (
                      <div className="space-y-1">
                        <div className="text-[11px] text-slate-400">
                          En silla ahora ({servingList.length}/{chairsCount}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {servingList.map((serving) => (
                            <div
                              key={serving.id}
                              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-white font-semibold"
                            >
                              <span className="text-emerald-400">#{serving.turn_number}</span>
                              <span>
                                {serving.customer_name} ({serving.service_name} · {serving.duration_minutes}m)
                              </span>
                              <button
                                type="button"
                                onClick={() => updateAppointmentStatus(serving.id, "completed")}
                                className="px-1.5 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-bold hover:bg-emerald-400 cursor-pointer"
                              >
                                Finalizar
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="text-slate-400">Ningún turno en silla todavía.</div>
                    );
                  })()}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWalkIn((v) => !v)}
                    className="px-3 py-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-semibold cursor-pointer"
                  >
                    + Turno Presencial (Sin teléfono)
                  </button>
                  {biz.slug && (
                    <a
                      href={`/turnos/${biz.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-medium"
                    >
                      📺 Pantalla TV / Fila
                    </a>
                  )}
                  <button
                    onClick={callNextTurn}
                    className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                  >
                    ▶ Llamar Siguiente Turno
                  </button>
                </div>
              </div>

              {/* Quick Shop Status Bar */}
              <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-2">
                <span className="text-slate-400 mr-1">Estado actual del barbero/local:</span>
                {(
                  [
                    { id: "open", label: "🟢 Abierto / Atendiendo" },
                    { id: "lunch", label: "🍽️ En Almuerzo" },
                    { id: "paused", label: "⏸️ Pausa breve" },
                    { id: "closed", label: "🔴 Cerrado hoy" },
                  ] as const
                ).map((st) => {
                  const active = (biz.shop_status || "open") === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => changeShopStatus(st.id)}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                        active
                          ? "bg-emerald-500/20 border-emerald-400 text-white font-semibold"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>

              {/* Walk-in Quick Form */}
              {showWalkIn && (
                <form
                  onSubmit={createWalkInTurn}
                  className="p-3 rounded-xl bg-slate-950 border border-sky-500/40 grid md:grid-cols-4 gap-2 items-end"
                >
                  <div>
                    <label className="block text-slate-400 mb-1">Nombre / Apodo *</label>
                    <input
                      required
                      value={walkInName}
                      onChange={(e) => setWalkInName(e.target.value)}
                      placeholder="Ej. Don Pedro / Camisa azul"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Servicio (duración) *</label>
                    <select
                      value={walkInServiceId || services.find((s) => s.active)?.id || ""}
                      onChange={(e) => setWalkInServiceId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700"
                    >
                      {services
                        .filter((s) => s.active)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.duration_minutes} min)
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">WhatsApp (opcional)</label>
                    <input
                      value={walkInPhone}
                      onChange={(e) => setWalkInPhone(e.target.value)}
                      placeholder="Opcional si no tiene cel"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="submit"
                      className="flex-1 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold cursor-pointer"
                    >
                      Asignar Turno
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowWalkIn(false)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Appointments Agenda */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-800 text-sm font-semibold">
                Fila y Agenda de Turnos ({appointments.length})
              </div>
              {appointments.length === 0 ? (
                <div className="p-5 text-xs text-slate-400">
                  Aún no hay turnos agendados. Pruébalo en <strong>Probar mi Bot</strong> o agrega un{" "}
                  <strong>+ Turno Presencial</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="p-3">Turno / Espera</th>
                        <th className="p-3">Servicio</th>
                        <th className="p-3">Cliente</th>
                        <th className="p-3">Estado</th>
                        <th className="p-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {appointments.map((a) => {
                        const qi = queueInfo[a.id];
                        const isWalkIn =
                          a.source === "walkin" || a.customer_phone.startsWith("presencial_");
                        return (
                          <tr key={a.id}>
                            <td className="p-3 font-semibold text-white">
                              <div>
                                <span className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-400 mr-2 font-mono">
                                  #{a.turn_number}
                                </span>
                                {(a.appointment_date_str || String(a.appointment_date)).slice(0, 10)} ·{" "}
                                {qi ? qi.estimatedTime : a.appointment_time}
                              </div>
                              {qi && (
                                <div className="text-[11px] text-emerald-300 font-normal mt-0.5">
                                  {qi.ahead} delante · espera ~{qi.estimatedWaitMin} min
                                </div>
                              )}
                            </td>
                            <td className="p-3">
                              <div>{a.service_name}</div>
                              <div className="text-slate-400">
                                {formatMoney(a.service_price, biz.currency)} · {a.duration_minutes} min
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5">
                                <span>{a.customer_name}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] ${
                                    isWalkIn
                                      ? "bg-sky-500/15 text-sky-300"
                                      : "bg-emerald-500/15 text-emerald-300"
                                  }`}
                                >
                                  {isWalkIn ? "Presencial" : "WhatsApp"}
                                </span>
                              </div>
                              <div className="text-slate-400">
                                {a.customer_phone.startsWith("presencial_")
                                  ? "Sin teléfono"
                                  : `+${a.customer_phone}`}
                              </div>
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded-full ${
                                  a.status === "serving"
                                    ? "bg-amber-500/20 text-amber-300 font-semibold"
                                    : a.status === "confirmed"
                                    ? "bg-emerald-500/15 text-emerald-400"
                                    : a.status === "absent"
                                    ? "bg-orange-500/20 text-orange-300"
                                    : a.status === "completed"
                                    ? "bg-sky-500/15 text-sky-300"
                                    : "bg-red-500/15 text-red-400"
                                }`}
                              >
                                {a.status === "serving"
                                  ? "En silla"
                                  : a.status === "confirmed"
                                  ? "En espera"
                                  : a.status === "absent"
                                  ? "Ausente"
                                  : a.status === "completed"
                                  ? "Atendido"
                                  : "Cancelado"}
                              </span>
                            </td>
                            <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                              {a.status === "confirmed" && (
                                <>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "serving")}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 font-semibold cursor-pointer"
                                    title="Pasar directo a la silla ahora (aunque haya otros adelante)"
                                  >
                                    Atender YA
                                  </button>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "absent", true)}
                                    className="px-2.5 py-1.5 rounded-lg border border-orange-500/40 text-orange-300 hover:bg-orange-500/10 cursor-pointer"
                                    title="No está en el punto: marcar ausente y llamar al siguiente"
                                  >
                                    Ausente / Saltar
                                  </button>
                                </>
                              )}
                              {a.status === "absent" && (
                                <>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "serving")}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 font-semibold cursor-pointer"
                                  >
                                    Atender YA
                                  </button>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "confirmed")}
                                    className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                                  >
                                    Reincorporar
                                  </button>
                                </>
                              )}
                              {a.status === "serving" && (
                                <>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "completed")}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                                  >
                                    Completado
                                  </button>
                                  <button
                                    onClick={() => updateAppointmentStatus(a.id, "absent", true)}
                                    className="px-2.5 py-1.5 rounded-lg border border-orange-500/40 text-orange-300 hover:bg-orange-500/10 cursor-pointer"
                                  >
                                    No llegó / Siguiente
                                  </button>
                                </>
                              )}
                              {(a.status === "confirmed" || a.status === "absent") && (
                                <button
                                  onClick={() => updateAppointmentStatus(a.id, "cancelled")}
                                  className="px-2 py-1.5 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/10 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: FUNNEL CONFIG */}
        {tab === "funnel" && (
          <InvoiceDetailsSettings key={biz.id} businessId={biz.id} details={biz.invoice_details} onSaved={(details) => {
            setBiz((current) => current && { ...current, invoice_details: details });
          }} />
        )}
        {tab === "funnel" && (
          <form
            onSubmit={(event) => saveFunnel(event, "funnel")}
            onChange={settingsEdited}
            onInvalid={() => showInvalidSettings("funnel")}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">Nombre comercial</label>
                <input
                  value={biz.name}
                  onChange={(e) => setBiz({ ...biz, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Moneda del catálogo y chatbot</label>
                <select
                  value={biz.currency}
                  onChange={(e) => setBiz({ ...biz, currency: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                >
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              {biz.enable_physical && (
                <div>
                  <label className="block text-slate-400 mb-1">Modo de cobro del domicilio (productos físicos)</label>
                  <select
                    value={biz.shipping_mode}
                    onChange={(e) =>
                      setBiz({ ...biz, shipping_mode: e.target.value as BusinessData["shipping_mode"] })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  >
                    <option value="on_delivery">Según recorrido / barrio (se coordina al despachar)</option>
                    <option value="distance">Por distancia exacta en km (OpenStreetMap)</option>
                    <option value="zones">Por zonas / barrios con precio configurado</option>
                    <option value="fixed">Tarifa fija única</option>
                  </select>
                </div>
              )}
              {biz.enable_physical && biz.shipping_mode === "distance" && (
                <>
                  <div>
                    <label className="block text-slate-400 mb-1">Valor por km ({biz.currency})</label>
                    <input
                      type="number"
                      step={getCurrencyMeta(biz.currency).step}
                      value={biz.price_per_km}
                      onChange={(e) => setBiz({ ...biz, price_per_km: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Domicilio mínimo ({biz.currency})</label>
                    <input
                      type="number"
                      step={getCurrencyMeta(biz.currency).step}
                      value={biz.min_shipping_cost}
                      onChange={(e) => setBiz({ ...biz, min_shipping_cost: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                </>
              )}
              {biz.enable_physical && biz.shipping_mode === "fixed" && (
                <div>
                  <label className="block text-slate-400 mb-1">Tarifa fija de domicilio ({biz.currency})</label>
                  <input
                    type="number"
                    step={getCurrencyMeta(biz.currency).step}
                    value={biz.shipping_cost}
                    onChange={(e) => setBiz({ ...biz, shipping_cost: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>
              )}
              {biz.enable_physical && biz.shipping_mode === "zones" && (
                <div className="md:col-span-2">
                  <label className="block text-slate-400 mb-1">
                    Zonas de domicilio (una por línea: <code>Nombre Zona=Precio</code>)
                  </label>
                  <textarea
                    rows={3}
                    value={biz.shipping_zones}
                    onChange={(e) => setBiz({ ...biz, shipping_zones: e.target.value })}
                    placeholder={"Recoger en local=0\nZona cercana=4000\nZona norte=7000"}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                  />
                </div>
              )}
              <div>
                <label className="block text-slate-400 mb-1">WhatsApp del dueño para alertas de pedidos y de asesor</label>
                <input
                  value={biz.alert_phone || ""}
                  onChange={(e) => setBiz({ ...biz, alert_phone: e.target.value })}
                  placeholder="Ej. 573001234567"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                />
              </div>
            </div>

            {biz.enable_physical && (
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-400" />
                  Ubicación de tu Local en OpenStreetMap (para medir distancia de domicilios)
                </div>
                <OsmLocationPicker
                  businessId={businessId}
                  lat={biz.store_lat}
                  lng={biz.store_lng}
                  address={biz.store_address}
                  onChange={(lat, lng, addr) => {
                    settingsEdited();
                    setBiz({
                      ...biz,
                      store_lat: lat,
                      store_lng: lng,
                      store_address: addr !== undefined ? addr : biz.store_address,
                    });
                  }}
                />
              </div>
            )}

            {/* Wompi & Delivery Tracking Config */}
            {(biz.enable_physical || biz.enable_digital) && (
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-white">
                    Métodos de pago y seguimiento
                  </span>
                  {biz.enable_physical && (
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                      <input
                        type="checkbox"
                        checked={biz.delivery_tracking_enabled ?? true}
                        onChange={(e) =>
                          setBiz({ ...biz, delivery_tracking_enabled: e.target.checked })
                        }
                        className="accent-emerald-500 w-4 h-4"
                      />
                      <span>🛵 Habilitar link de seguimiento Delivery en tiempo real</span>
                    </label>
                  )}
                </div>

                {biz.enable_physical && (
                  <label className="flex items-center gap-2 text-slate-200">
                    <input
                      type="checkbox"
                      checked={biz.cash_on_delivery_enabled}
                      onChange={(e) => setBiz({ ...biz, cash_on_delivery_enabled: e.target.checked })}
                      className="accent-emerald-500 w-4 h-4"
                    />
                    <span>Aceptar efectivo al recibir o en el local</span>
                  </label>
                )}
                <fieldset className="space-y-2">
                  <legend className="font-medium text-slate-200">Cuentas para transferencias</legend>
                  <p className="text-xs text-slate-400">Escribe el número y el titular de las cuentas que quieres ofrecer. Deja en blanco las que no usas.</p>
                  <div className="grid gap-3 md:grid-cols-3">
                    {transferProviders.map((provider) => (
                      <label key={provider} className="grid gap-1 text-slate-300">
                        {transferProviderLabels[provider]}
                        <textarea
                          rows={2}
                          maxLength={maxTransferAccountLength}
                          value={biz.transfer_accounts?.[provider] ?? ""}
                          onChange={(e) => setBiz({ ...biz, transfer_accounts: {
                            ...biz.transfer_accounts,
                            [provider]: e.target.value,
                          } })}
                          placeholder={provider === "nequi" ? "Celular y titular" : "Tipo de cuenta, número y titular"}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
                        />
                      </label>
                    ))}
                  </div>
                  <label className="grid gap-1 text-slate-300">
                    Instrucciones generales de transferencia
                    <input
                      value={biz.payment_instructions}
                      onChange={(e) => setBiz({ ...biz, payment_instructions: e.target.value })}
                      placeholder="Datos para transferir si no configuras ninguna cuenta arriba"
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
                    />
                  </label>
                </fieldset>
                <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(biz.wompi_enabled)}
                    onChange={(e) => setBiz({ ...biz, wompi_enabled: e.target.checked })}
                    className="accent-emerald-500 w-4 h-4"
                  />
                  <span>Aceptar pago en línea con Wompi (COP)</span>
                </label>

                {biz.wompi_enabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-800">
                    <p className="text-xs text-slate-300">Para mostrar la opción de tarjeta, usa COP y guarda la llave pública y los dos secretos de Wompi.</p>
                    <div className="text-slate-400 flex flex-wrap items-center gap-2">
                      <span>URL Webhook Eventos en Wompi:</span>
                      <code className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-400">
                        https://what.appzplay.online/api/webhook/wompi
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          const url = `${window.location.origin}/api/webhook/wompi`;
                          navigator.clipboard?.writeText(url);
                          notify("URL Webhook Wompi copiada");
                        }}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        Copiar
                      </button>
                    </div>
                    <div className="grid md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-slate-400 mb-1">Llave Pública Wompi (Public Key)</label>
                        <input
                          value={biz.wompi_public_key || ""}
                          onChange={(e) => setBiz({ ...biz, wompi_public_key: e.target.value })}
                          placeholder="pub_prod_... o pub_test_..."
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Secreto de Integridad {biz.has_wompi_integrity_secret ? "(✓ guardado)" : ""}
                        </label>
                        <input
                          type="password"
                          value={wompiIntegrityInput}
                          onChange={(e) => setWompiIntegrityInput(e.target.value)}
                          placeholder={
                            biz.has_wompi_integrity_secret
                              ? "Dejar vacío para conservar el actual"
                              : "prod_integrity_..."
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Secreto de Eventos {biz.has_wompi_events_secret ? "(✓ guardado)" : ""}
                        </label>
                        <input
                          type="password"
                          value={wompiEventsInput}
                          onChange={(e) => setWompiEventsInput(e.target.value)}
                          placeholder={
                            biz.has_wompi_events_secret
                              ? "Dejar vacío para conservar el actual"
                              : "prod_events_..."
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-slate-400">Mensaje de Bienvenida (Paso INICIO)</label>
                <div className="flex flex-wrap items-center gap-1">
                  {["✅", "👋", "✂️", "🍔", "📅", "📍", "💳", "📩", "1️⃣", "2️⃣", "3️⃣"].map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        settingsEdited();
                        setBiz({ ...biz, welcome_message: `${biz.welcome_message}${em} ` });
                      }}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                      title={`Insertar ${em}`}
                    >
                      {em}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      settingsEdited();
                      const defaults = buildModuleDefaults(biz.name, {
                        enablePhysical: biz.enable_physical,
                        enableDigital: biz.enable_digital,
                        enableAppointments: biz.enable_appointments,
                      });
                      setBiz({
                        ...biz,
                        welcome_message: defaults.welcomeMessage,
                        faq_text: defaults.faqText,
                      });
                      notify("Plantilla de bienvenida y preguntas adaptada al módulo actual (recuerda Guardar)");
                    }}
                    className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-medium cursor-pointer"
                  >
                    ✨ Plantilla según módulo ✅
                  </button>
                </div>
              </div>
              <textarea
                rows={5}
                value={biz.welcome_message}
                onChange={(e) => setBiz({ ...biz, welcome_message: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Preguntas Frecuentes (Botón Dudas)</label>
              <textarea
                rows={3}
                value={biz.faq_text}
                onChange={(e) => setBiz({ ...biz, faq_text: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Mensaje al pasar a Asesor Humano</label>
              <textarea
                rows={2}
                value={biz.human_handoff_text}
                onChange={(e) => setBiz({ ...biz, human_handoff_text: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
              />
            </div>

            <SettingsSaveControls form="funnel" save={settingsSave} label="Guardar configuración del embudo" />
          </form>
        )}

        {/* TAB 3: LIVE INBOX */}
        {tab === "inbox" && (
          <section
            ref={inboxWorkspace}
            aria-label="Área de Inbox"
            className={inboxExpanded
              ? "fixed inset-0 z-40 flex h-dvh flex-col bg-slate-950 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
              : "space-y-2"}
          >
            <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 ${inboxExpanded ? "border-b border-slate-800 bg-slate-900 p-2 sm:px-4" : ""}`}>
              {inboxExpanded && <h2 className="mr-auto px-2 text-sm font-semibold">Inbox en Vivo</h2>}
              <button
                type="button"
                aria-pressed={inboxSounds}
                onClick={toggleInboxSounds}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:bg-slate-800"
              >
                {inboxSounds ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
                Sonido de avisos
              </button>
              <button
                type="button"
                onClick={toggleInboxFullscreen}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {inboxExpanded ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
                {inboxExpanded ? "Salir de pantalla completa" : "Pantalla completa"}
              </button>
            </div>
            {orderAlerts.latest && (
              <OrderAlertBanner alert={orderAlerts.latest} count={orderAlerts.count} busy={Boolean(reviewingOrder)}
                onOpen={(id) => { if (inboxExpanded) exitInboxFullscreen(); openOrderAlert(id); }} onReview={reviewOrderAlert} />
            )}
            {attentionSession && (
              <div role="status" className="flex shrink-0 justify-center p-2">
                <button type="button" onClick={() => selectInboxChat(attentionSession.id)} className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-800 px-4 py-2 text-sm font-semibold text-white shadow-lg">
                  <span aria-hidden="true" className="size-2 shrink-0 animate-pulse rounded-full bg-amber-300 motion-reduce:animate-none" />
                  {inboxAttentionLabel(attentionSession)} · {inboxContactName(attentionSession)}
                </button>
              </div>
            )}
            {inboxExpanded && toast && (
              <p role="status" className="shrink-0 border-b border-emerald-800 bg-emerald-950 px-4 py-2 text-sm text-emerald-200">{toast}</p>
            )}
            <div className={`grid overflow-hidden bg-slate-950 md:grid-cols-[minmax(16rem,32%)_minmax(0,1fr)] ${
              inboxExpanded ? "min-h-0 flex-1" : "h-[min(76dvh,760px)] min-h-[440px] rounded-2xl border border-slate-800"
            }`}>
              <aside aria-label="Conversaciones" className={`${activeSession ? "hidden md:flex" : "flex"} min-h-0 min-w-0 flex-col bg-slate-900 md:border-r md:border-slate-800`}>
                <div className="space-y-3 border-b border-slate-800 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold">Conversaciones</h2>
                    {sessions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => deleteInboxScope({ scope: "all" })}
                        className="flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                      >
                        <Trash2 className="size-3.5" />
                        Limpiar todo
                      </button>
                    )}
                  </div>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 focus-within:border-emerald-600">
                    <Search className="size-4 shrink-0 text-slate-400" />
                    <input
                      type="search"
                      aria-label="Buscar conversaciones"
                      value={inboxSearch}
                      onChange={(event) => setInboxSearch(event.target.value)}
                      placeholder="Buscar un chat"
                      className="min-h-11 w-full min-w-0 bg-transparent text-sm outline-none"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5" aria-label="Filtrar conversaciones">
                    {([["all", "Todos"], ["pending", "Por atender"], ["human", "Con asesor"], ["web", "Tienda web"], ["table", "Mesas QR"]] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={inboxFilter === value}
                        onClick={() => setInboxFilter(value)}
                        className="min-h-9 rounded-full border border-slate-700 px-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
                  {!visibleSessions.length && <p className="p-3 text-sm text-slate-400">{sessions.length ? "No hay chats que coincidan." : "Aún no hay conversaciones."}</p>}
                  {visibleSessions.map((session) => (
                    <div
                      key={session.id}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        const trigger = event.currentTarget.querySelector<HTMLButtonElement>("[aria-haspopup=menu]");
                        if (trigger) openChatMenu(session.id, event.clientX, event.clientY, trigger);
                      }}
                      className={`flex rounded-xl border transition ${selectedSessionId === session.id
                        ? "border-emerald-500/40 bg-emerald-950/55"
                        : "border-transparent hover:bg-slate-800/80"}`}
                    >
                      <button type="button" onClick={() => selectInboxChat(session.id)} className="flex min-w-0 flex-1 items-center gap-2.5 p-2 text-left">
                        <InboxAvatar session={session} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-white">{inboxContactName(session)}</span>
                            <span className="shrink-0 text-[10px] tabular-nums text-slate-400">{formatBogotaTime(session.last_interaction)}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-slate-400">
                            {inboxAttentionLabel(session) && (
                              <span className="mr-1.5 inline-flex items-center gap-1 font-semibold text-amber-300">
                                <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-amber-300 motion-reduce:animate-none" />
                                {inboxAttentionLabel(session)}
                              </span>
                            )}
                            {isTableChatPhone(session.phone) && <span className="mr-1.5 font-semibold text-sky-300">QR</span>}
                            {session.last_message || "Sin mensajes"}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Opciones de ${inboxContactName(session)}`}
                        aria-haspopup="menu"
                        aria-expanded={chatMenu?.sessionId === session.id}
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          openChatMenu(session.id, rect.left, rect.bottom + 4, event.currentTarget);
                        }}
                        className="my-1 mr-1 grid size-11 shrink-0 place-items-center self-center rounded-lg text-slate-300 hover:bg-slate-700"
                      >
                        <Ellipsis className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </aside>

              <section aria-label="Conversación" className={`${activeSession ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-col`}>
                {!activeSession ? (
                  <div className="grid flex-1 place-items-center p-6 text-center">
                    <div className="space-y-3">
                      <MessageSquare className="mx-auto size-9 text-emerald-400/80" />
                      <p className="text-sm text-slate-400">Selecciona una conversación para ver sus mensajes.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <header className="flex min-h-16 items-center gap-2 border-b border-slate-800 bg-slate-900 px-2 py-2 sm:gap-3 sm:px-4">
                      <button type="button" aria-label="Volver a conversaciones" onClick={() => selectInboxChat("")} className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-slate-800 md:hidden">
                        <ArrowLeft className="size-5" />
                      </button>
                      <InboxAvatar session={activeSession} />
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-sm font-semibold text-white">{inboxContactName(activeSession)}</h2>
                        <p className="truncate text-xs text-slate-400">
                          {activeTableChat ? "Chat de mesa · QR" : (
                            <>
                              {isStorefrontPhone(activeSession.phone) ? "Tienda web" : callHref ? `+${dialNumber}` : "WhatsApp"}
                              {activeSession.advisor_requested_at ? " · Pide asesor" : activeSession.bot_paused ? " · Con asesor" : " · Bot activo"}
                            </>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {inboxMedia && canUseInboxMedia && <ChatCallControl key={inboxMedia} endpoint={inboxMedia} participant="human" />}
                        {callHref && (
                          <a href={callHref} aria-label="Llamar al contacto" title="Abrir el marcador del dispositivo" className="grid size-11 place-items-center rounded-xl border border-slate-700 text-emerald-300 hover:bg-slate-800">
                            <Phone className="size-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label="Opciones de esta conversación"
                          aria-haspopup="menu"
                          aria-expanded={chatMenu?.sessionId === activeSession.id}
                          onClick={(event) => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            openChatMenu(activeSession.id, rect.right - 224, rect.bottom + 4, event.currentTarget);
                          }}
                          className="grid size-11 place-items-center rounded-xl text-slate-300 hover:bg-slate-800"
                        >
                          <Ellipsis className="size-5" />
                        </button>
                      </div>
                    </header>

                    {inboxMedia && (waitingForAdvisor || canUseInboxMedia) && (
                      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2 text-xs">
                        <p className="text-slate-200">{waitingForAdvisor ? "El cliente pidió hablar con un asesor." : "Atención con asesor activa"}</p>
                        <div className="flex items-center gap-2">
                          {waitingForAdvisor && <>
                            <button type="button" className="min-h-9 rounded-lg bg-emerald-500 px-3 font-semibold text-slate-950 disabled:opacity-60" disabled={inboxHandoffBusy} onClick={() => void handleHandoff(inboxMedia, "handoff-accept")}>Aceptar</button>
                            <button type="button" className="min-h-9 rounded-lg border border-slate-700 px-3 text-slate-200 disabled:opacity-60" disabled={inboxHandoffBusy} onClick={() => void handleHandoff(inboxMedia, "handoff-decline")}>Rechazar</button>
                          </>}
                          {canUseInboxMedia && <button type="button" className="min-h-9 rounded-lg border border-slate-700 px-3 text-slate-200 disabled:opacity-60" disabled={inboxHandoffBusy} onClick={() => void handleHandoff(inboxMedia, "handoff-end")}>Finalizar atención</button>}
                        </div>
                      </div>
                    )}

                    {activeSession.awaiting_reply && (
                      <p role="status" className="flex shrink-0 items-center gap-2 border-b border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200">
                        <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-amber-300 motion-reduce:animate-none" />
                        Mensaje pendiente de respuesta
                      </p>
                    )}
                    <div
                      ref={inboxScroll}
                      onScroll={(event) => {
                        const scroller = event.currentTarget;
                        inboxStickToBottom.current = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 72;
                      }}
                      className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain bg-slate-950 px-3 py-4 sm:px-5"
                    >
                      {messages.some((message) => message.content.includes("[Error envío WhatsApp:")) && (
                        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                          WhatsApp rechazó un mensaje. Revisa el detalle en la conversación.
                        </p>
                      )}
                      {!messages.length && <p className="pt-5 text-center text-sm text-slate-400">Sin mensajes en esta conversación.</p>}
                      {messages.map((message) => (
                        <div key={message.id} className={`flex ${message.direction === "inbound" ? "justify-start" : "justify-end"}`}>
                          <div className={`min-w-0 max-w-[92%] rounded-2xl border px-3 py-2 text-sm leading-relaxed sm:max-w-[80%] ${
                            message.direction === "inbound" ? "border-slate-700 bg-slate-800"
                              : message.sender === "human" ? "border-sky-800 bg-sky-950" : "border-emerald-800 bg-emerald-950"
                          }`}>
                            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.content}</p>
                            {inboxMedia && message.msg_type === "audio" && <ChatVoiceNote endpoint={inboxMedia} id={message.id} />}
                            {message.ui_payload?.receiptId && (
                              <a href={`/api/tienda/${encodeURIComponent(biz.slug)}/comprobante/${message.ui_payload.receiptId}`} target="_blank" rel="noreferrer" className="mt-2 block text-sm text-sky-200 underline">
                                Ver comprobante
                              </a>
                            )}
                            <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-[10px] text-slate-300">
                              <span>{message.sender === "bot" ? "Bot" : message.sender === "human" ? "Asesor" : "Cliente"}</span>
                              <time dateTime={message.created_at}>{formatBogotaTime(message.created_at)}</time>
                              <button
                                type="button"
                                onClick={() => deleteInboxScope({ scope: "message", messageId: message.id })}
                                className="grid size-7 place-items-center rounded hover:bg-white/10"
                                aria-label="Eliminar este mensaje"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <form onSubmit={sendHumanMessage} className="relative flex gap-2 border-t border-slate-800 bg-slate-900 p-2 sm:p-3">
                      <input
                        value={humanReply}
                        onChange={(event) => setHumanReply(event.target.value)}
                        aria-label="Respuesta manual"
                        placeholder="Escribe un mensaje"
                        className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 text-base outline-none focus:border-emerald-600 sm:text-sm"
                      />
                      {inboxMedia && canUseInboxMedia && <VoiceNoteComposer key={inboxMedia} endpoint={inboxMedia} disabled={inboxSending} onSent={() => {
                        inboxStickToBottom.current = true;
                        void loadInbox();
                      }} />}
                      <button type="submit" aria-label="Enviar" disabled={inboxSending || !humanReply.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-500 text-slate-950 disabled:opacity-45">
                        <Send className="size-4" />
                      </button>
                    </form>
                  </>
                )}
              </section>
            </div>
            {chatMenu && menuSession && (
              <div
                ref={chatMenuRef}
                role="menu"
                aria-label="Opciones del chat"
                style={{ left: chatMenu.x, top: chatMenu.y }}
                className="fixed z-50 w-56 space-y-0.5 rounded-xl border border-slate-700 bg-slate-900 p-1.5 text-sm shadow-xl"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    closeChatMenu();
                    return;
                  }
                  if (event.key === "Tab") {
                    closeChatMenu();
                    return;
                  }
                  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const items = [...event.currentTarget.querySelectorAll("button")];
                  const index = items.indexOf(document.activeElement as HTMLButtonElement);
                  const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
                    : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                  items[next]?.focus();
                }}
              >
                {!isTableChatPhone(menuSession.phone) && (
                  <button type="button" role="menuitem" onClick={() => {
                    closeChatMenu();
                    void toggleBotPause(menuSession);
                  }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-slate-800 focus:bg-slate-800">
                    <Pause className="size-4" /> {menuSession.bot_paused ? "Reactivar bot" : "Pausar bot"}
                  </button>
                )}
                {!isStorefrontPhone(menuSession.phone) && (
                  <button type="button" role="menuitem" onClick={async () => {
                    closeChatMenu();
                    try {
                      await navigator.clipboard.writeText(`+${menuSession.phone}`);
                      notify("Teléfono copiado");
                    } catch {
                      notify("No se pudo copiar el teléfono.");
                    }
                  }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-slate-800 focus:bg-slate-800">
                    <Copy className="size-4" /> Copiar teléfono
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => {
                  closeChatMenu();
                  void deleteInboxScope({ scope: "chat", sessionId: menuSession.id });
                }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-slate-800 focus:bg-slate-800">
                  <Trash2 className="size-4" /> Vaciar chat
                </button>
                <button type="button" role="menuitem" onClick={() => {
                  closeChatMenu();
                  void deleteInboxScope({ scope: "hide", sessionId: menuSession.id });
                }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-rose-300 hover:bg-slate-800 focus:bg-slate-800">
                  <X className="size-4" /> Eliminar chat de Inbox
                </button>
              </div>
            )}
          </section>
        )}

        {/* TAB 4: ORDERS */}
        {tab === "orders" && (biz.enable_digital || biz.enable_physical) && (
          <div className="space-y-3">
            <nav aria-label="Vistas de pedidos" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={!showBills && ordersView === "attention"} onClick={() => selectOrdersView("attention")}
                className="min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-4 text-sm font-semibold text-slate-200 hover:bg-slate-800 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200">
                Por atender{attention ? ` (${attention.counts.all})` : ""}
              </button>
              <button type="button" aria-pressed={!showBills && ordersView === "history"} onClick={() => selectOrdersView("history")}
                className="min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-4 text-sm font-semibold text-slate-200 hover:bg-slate-800 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200">
                Todos los pedidos
              </button>
              {biz.enable_physical && <button type="button" aria-pressed={showBills} onClick={() => {
                setBillFocus({ id: "", closed: false });
                setShowBills(true);
              }} className="min-h-11 rounded-xl border border-slate-800 bg-slate-900 px-4 text-sm font-semibold text-slate-200 hover:bg-slate-800 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-950 aria-pressed:text-emerald-200">
                Comandas de mesa
              </button>}
              {!showBills && <button type="button" disabled={totalOrders === 0} onClick={() => setOrderDeletion({ scope: "all", count: totalOrders })}
                className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-500/40 bg-slate-900 px-3 text-sm font-semibold text-rose-300 hover:bg-rose-950 disabled:opacity-40">
                <Trash2 className="size-4" aria-hidden="true" /> Vaciar pedidos
              </button>}
            </nav>
            {showBills && biz.enable_physical ? (
              <TableBillsPanel key={`${biz.id}:${billFocus.id}:${billFocus.closed}`} businessId={biz.id} focusId={billFocus.id} focusClosed={billFocus.closed} />
            ) : <>
            {biz.enable_physical && <DeliveryDrivers key={biz.id} businessId={biz.id} drivers={drivers} onChange={setDrivers} />}

            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden" aria-busy={ordersLoading}>
              {ordersView === "history" && (
                <OrderListFilterForm value={orderFilterDraft} onChange={setOrderFilterDraft} onSearch={(filters) => { void loadOrders({ page: 1, filters }); }} loading={ordersLoading} />
              )}
              {orderPagination.total > 0 && (
                <nav aria-label="Paginación de pedidos" className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2.5 text-xs">
                  <p aria-live="polite" className="text-slate-300">
                    Pedidos {(orderPagination.page - 1) * orderPagination.perPage + 1}–{Math.min(orderPagination.page * orderPagination.perPage, orderPagination.total)} de {orderPagination.total}
                  </p>
                  {orderPagination.pages > 1 && (
                    <div className="flex items-center gap-2">
                      <button type="button" disabled={ordersLoading || orderPagination.page <= 1} onClick={() => void loadOrders({ page: orderPagination.page - 1 })} className="min-h-10 rounded-lg border border-slate-700 px-3 font-semibold hover:bg-slate-800 disabled:opacity-40">Anterior</button>
                      <span className="tabular-nums text-slate-300">Página {orderPagination.page} de {orderPagination.pages}</span>
                      <button type="button" disabled={ordersLoading || orderPagination.page >= orderPagination.pages} onClick={() => void loadOrders({ page: orderPagination.page + 1 })} className="min-h-10 rounded-lg border border-slate-700 px-3 font-semibold hover:bg-slate-800 disabled:opacity-40">Siguiente</button>
                    </div>
                  )}
                </nav>
              )}
              {ordersError && <p role="alert" className="px-3 py-2 text-xs text-rose-300">{ordersError}</p>}
              {ordersView === "attention" ? (
                <OrderAttentionList orders={orders} group={attentionGroup} counts={attention?.counts ?? null}
                  asOf={attention?.asOf ?? ""} loading={ordersLoading || (!attention && !ordersError)} hasError={Boolean(ordersError)}
                  currency={biz.currency} drivers={activeDrivers} onGroupChange={selectAttentionGroup} onReceipt={setReceiptOrderId}
                  onOpenBill={openTableBill}
                  onDelete={(id) => setOrderDeletion({ scope: "order", id })}
                  onAdvance={(order, status, driverId) => updateOrderStatus(order.id, status, driverId, status === "paid" ? undefined : order.status)}
                />
              ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-3">Pedido / Producto</th>
                      <th className="p-3">Cliente</th>
                      <th className="p-3">Total</th>
                      <th className="p-3">Estado</th>
                      <th className="p-3 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {!orders.length && !ordersLoading && !ordersError && <tr><td colSpan={5} className="p-5 text-center text-slate-400">{ordersFiltered ? "No encontramos pedidos con esos filtros." : "Aún no hay pedidos."}</td></tr>}
                    {orders.map((o) => {
                      const local = isLocalFulfillment(o.fulfillment_mode);
                      const enRoute = o.status === "on_the_way" || o.status === "shipped";
                      const statusMeta: Record<string, { label: string; cls: string }> = {
                        pending: { label: "Pendiente", cls: "bg-amber-500/20 text-amber-300" },
                        paid: { label: "Pagado", cls: "bg-emerald-500/20 text-emerald-300" },
                        preparing: { label: "🍳 En cocina", cls: "bg-orange-500/20 text-orange-300" },
                        ready: { label: orderReadyLabel(o.fulfillment_mode), cls: "bg-teal-500/20 text-teal-300" },
                        on_the_way: { label: "🛵 En camino", cls: "bg-sky-500/20 text-sky-300" },
                        shipped: { label: "🛵 Enviado", cls: "bg-sky-500/20 text-sky-300" },
                        delivered: { label: orderCompletedLabel(o.fulfillment_mode), cls: "bg-emerald-600/25 text-emerald-300" },
                        cancelled: { label: "Cancelado", cls: "bg-red-500/20 text-red-300" },
                      };
                      const st = statusMeta[o.status] || {
                        label: o.status,
                        cls: "bg-slate-800 text-slate-200",
                      };
                      const cashDue = o.payment_method === "cash" && !o.paid_at && o.status !== "cancelled";
                      const tableDue = Boolean(o.restaurant_table_id) && !o.paid_at && o.status !== "cancelled";
                      const modality = o.type === "fisico" ? orderFulfillmentLabels[o.fulfillment_mode ?? "delivery"] : o.type;
                      return (
                        <tr key={o.id}>
                          <td className="p-3">
                            <div className="font-semibold text-white">
                              {o.items?.length ? o.items.map((item) => (
                                <div key={orderItemKey(item)}>
                                  {item.quantity} × {item.name}
                                  {item.options?.length ? <div className="font-normal text-amber-200">{orderItemOptions(item)}</div> : null}
                                </div>
                              )) : o.product_name}
                            </div>
                            <div className="text-slate-400 font-mono">
                              #{o.id.slice(0, 8).toUpperCase()} · {o.is_table_bill ? "Comanda de mesa" : o.table_request_id ? "Pedido por QR" : modality}
                              {!o.table_request_id && isStorefrontPhone(o.customer_phone) ? " · Tienda web" : ""}
                              {o.fulfillment_mode === "dine_in" && !o.table_name ? " · Sin mesa" : ""}
                            </div>
                            <OrderObservations note={o.observations} />
                          </td>
                          <td className="p-3">
                            <div className={o.table_name ? "font-semibold text-teal-300" : undefined}>{o.table_name || o.customer_data?.nombre || o.customer_phone}</div>
                            {o.table_name && o.customer_data?.nombre && <div className="text-slate-400">{o.customer_data.nombre}</div>}
                            <div className="text-slate-400">
                              {o.customer_data?.correo ||
                                `${o.customer_data?.ciudad || ""} ${o.customer_data?.direccion || ""}`}
                            </div>
                            {!local && o.customer_data?.distance_km && (
                              <div className="text-emerald-400 font-medium mt-0.5">
                                📏 {o.customer_data.distance_km} km de distancia
                              </div>
                            )}
                            {!local && o.driver_name && (
                              <div className="text-sky-300 mt-0.5">
                                🛵 {o.driver_name} {o.driver_phone ? `(${o.driver_phone})` : ""}
                              </div>
                            )}
                          </td>
                          <td className="p-3 font-semibold text-emerald-400">
                            {formatMoney(o.total, biz.currency)}
                            {o.payment_method && (
                              <div className="mt-1 font-normal text-slate-300">{paymentMethodLabel(o.payment_method, o.transfer_provider, o.fulfillment_mode)}</div>
                            )}
                            {(cashDue || tableDue) && <div className="mt-0.5 text-amber-300">Pendiente de cobro</div>}
                            {o.restaurant_table_id && o.paid_at && o.status !== "paid" && <div className="mt-0.5 text-emerald-300">Cobrado en el local</div>}
                            {o.payment_method === "cash" && o.paid_at && o.status !== "paid" && (
                              <div className="mt-0.5 text-emerald-300">Efectivo cobrado</div>
                            )}
                          </td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-full font-medium ${st.cls}`}>
                              {st.label}
                            </span>
                            {Boolean(o.ready_rounds) && <p className="mt-1 font-semibold text-emerald-300">{readyTableRoundsLabel(o.ready_rounds ?? 0)}</p>}
                            {o.panel_alert_at && !o.panel_reviewed_at && o.status !== "cancelled" && (
                              <button type="button" disabled={Boolean(reviewingOrder)} onClick={() => void reviewOrderAlert(o.id)}
                                className="mt-1 flex items-center gap-1.5 rounded-lg border border-amber-500/30 px-2 py-1 text-left text-[11px] font-semibold text-amber-200 hover:bg-amber-500/10">
                                <span aria-hidden="true" className="size-1.5 shrink-0 animate-pulse rounded-full bg-amber-300 motion-reduce:animate-none" /> Marcar revisado
                              </button>
                            )}
                          </td>
                          <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                            {o.is_table_bill ? <button type="button" onClick={() => openTableBill(o.id, Boolean(o.paid_at) || o.status === "cancelled")}
                              className="min-h-9 rounded-lg border border-emerald-500/40 px-2.5 font-semibold text-emerald-200">
                              Ver comanda
                            </button> : <>
                            <button type="button" aria-label={`Eliminar pedido #${o.id.slice(0, 8).toUpperCase()}`} title="Eliminar pedido"
                              onClick={() => setOrderDeletion({ scope: "order", id: o.id })}
                              className="inline-grid min-h-9 w-9 place-items-center rounded-lg border border-slate-700 align-middle text-rose-300 hover:bg-rose-950">
                              <Trash2 className="size-4" aria-hidden="true" />
                            </button>
                            {o.type === "fisico" && (
                              <Link
                                href={`/pedido/${o.id}`}
                                target="_blank"
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200"
                              >
                                Rastreo
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            )}
                            {!local && o.customer_data?.customer_lat && o.customer_data?.customer_lng && (
                              <button
                                onClick={() => setMapOrder(o)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 cursor-pointer"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                Mapa
                              </button>
                            )}
                            {o.receipt_id && (
                              <button
                                type="button"
                                onClick={() => setReceiptOrderId(o.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/10 cursor-pointer"
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                                Ver comprobante
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setInvoiceOrderId(o.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-200 hover:bg-slate-800"
                            >
                              <FileText className="size-3.5" />
                              Factura
                            </button>
                            {(cashDue || tableDue || (o.status === "pending" && !o.paid_at)) && (
                              <button
                                onClick={() => updateOrderStatus(o.id, "paid")}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {cashDue || tableDue ? "Registrar cobro" : "Confirmar Pago"}
                              </button>
                            )}
                            {(o.status === "paid" || (o.status === "pending" && (cashDue || tableDue || (!local && o.payment_method === null)))) &&
                              o.type === "fisico" && (
                                <button
                                  onClick={() => updateOrderStatus(o.id, "preparing")}
                                  className="px-2.5 py-1.5 rounded-lg bg-orange-500/20 border border-orange-500/40 text-orange-300 hover:bg-orange-500/30 font-semibold cursor-pointer"
                                >
                                  🍳 En cocina
                                </button>
                              )}
                            {tableDue && o.status === "pending" && (
                              <button type="button" onClick={() => {
                                if (window.confirm(`¿Cancelar el pedido de ${o.table_name} y devolver las unidades al menú?`)) void updateOrderStatus(o.id, "cancelled");
                              }} className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-rose-300">Cancelar</button>
                            )}
                            {o.type === "fisico" && o.status === "preparing" && (
                              <button
                                onClick={() => updateOrderStatus(o.id, "ready")}
                                className="px-2.5 py-1.5 rounded-lg bg-teal-500/20 border border-teal-500/40 text-teal-300 font-semibold cursor-pointer"
                              >
                                Marcar listo y avisar
                              </button>
                            )}
                            {(local ? o.status === "ready" : enRoute) &&
                              o.type === "fisico" && (
                                <button
                                  onClick={() => updateOrderStatus(o.id, "delivered")}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                                >
                                  {local ? `Marcar ${orderCompletedLabel(o.fulfillment_mode).toLowerCase()}` : "✅ Entregado"}
                                </button>
                              )}
                            {!local && o.type === "fisico" && (o.status === "ready" || o.status === "preparing" || o.status === "paid" || enRoute) && (
                              <div className="mt-1.5">
                                <DeliveryDispatch
                                  key={`${o.status}:${o.delivery_driver_id ?? ""}`}
                                  drivers={activeDrivers}
                                  currentDriver={o.delivery_driver_id}
                                  enRoute={enRoute}
                                  onDispatch={(driverId) => updateOrderStatus(o.id, "on_the_way", driverId)}
                                />
                              </div>
                            )}
                            </>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
            </div>
            </>}
          </div>
        )}

        {/* TAB 4.5: CUSTOMERS / CEDULAS */}
        {tab === "customers" && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div>
                <h2 className="text-sm font-semibold">Clientes Registrados (Búsqueda por Cédula y Teléfono)</h2>
                <p className="text-slate-400">
                  Cualquier cliente registrado aquí con su cédula será reconocido automáticamente por WhatsApp para autocompletar sus datos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Buscar cédula, nombre o tel..."
                  className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    setEditingCustomerId(null);
                    setCCedula("");
                    setCNombre("");
                    setCPhone("");
                    setCCorreo("");
                    setCCiudad("");
                    setCDireccion("");
                    setCBirthday("");
                    setShowCustomerForm((v) => !v);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nuevo Cliente
                </button>
              </div>
            </div>

            {showCustomerForm && (
              <form
                onSubmit={saveCustomer}
                className="bg-slate-900 border border-emerald-500/40 rounded-2xl p-4 space-y-3"
              >
                <div className="font-semibold text-sm text-white">
                  {editingCustomerId ? "Editar Cliente" : "Registrar Cliente Nuevo"}
                </div>
                <div className="grid md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Cédula (opcional si pones teléfono)</label>
                    <input
                      value={cCedula}
                      onChange={(e) => setCCedula(e.target.value)}
                      placeholder="Ej. 1098765432"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Nombre completo *</label>
                    <input
                      required
                      value={cNombre}
                      onChange={(e) => setCNombre(e.target.value)}
                      placeholder="Ej. Carlos Pérez"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">WhatsApp / Teléfono (opcional si pones cédula)</label>
                    <input
                      value={cPhone}
                      onChange={(e) => setCPhone(e.target.value)}
                      placeholder="Ej. 573001234567"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Correo electrónico</label>
                    <input
                      value={cCorreo}
                      onChange={(e) => setCCorreo(e.target.value)}
                      placeholder="cliente@correo.com"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Ciudad</label>
                    <input
                      value={cCiudad}
                      onChange={(e) => setCCiudad(e.target.value)}
                      placeholder="Ej. Cartagena"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                  <label className="grid gap-1 text-slate-400">
                    Fecha de cumpleaños (opcional)
                    <input type="date" value={cBirthday} onChange={(event) => setCBirthday(event.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" />
                  </label>
                  <div>
                    <label className="block text-slate-400 mb-1">Dirección y barrio</label>
                    <input
                      value={cDireccion}
                      onChange={(e) => setCDireccion(e.target.value)}
                      placeholder="Ej. Los Caracoles Mz 4 Lt 8"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCustomerForm(false);
                      setEditingCustomerId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                  >
                    {editingCustomerId ? "Actualizar Cliente" : "Guardar Cliente"}
                  </button>
                </div>
              </form>
            )}

            {birthdays.length > 0 && (
              <section aria-label="Cumpleaños hoy" className="rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-amber-100">
                <h3 className="font-semibold">Cumpleaños hoy ({birthdays.length})</h3>
                <ul className="mt-2 divide-y divide-amber-700/40 text-sm">
                  {birthdays.map((customer) => {
                    const phone = customer.contact_phone || (/^[1-9]\d{6,14}$/.test(customer.phone) ? customer.phone : "");
                    return (
                      <li key={customer.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span>{customer.nombre || "Cliente"}</span>
                        {phone ? <a href={`tel:+${phone.length === 10 ? "57" : ""}${phone}`} className="underline">Llamar · {phone}</a>
                          : customer.correo ? <a href={`mailto:${customer.correo}`} className="min-w-0 break-all underline">{customer.correo}</a>
                            : <span className="text-xs text-amber-200/80">Sin contacto registrado</span>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-3">Cédula</th>
                      <th className="p-3">Cliente</th>
                      <th className="p-3">WhatsApp</th>
                      <th className="p-3">Ciudad / Dirección / Correo</th>
                      <th className="p-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {customers
                      .filter((c) => {
                        const q = customerSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          (c.cedula || "").toLowerCase().includes(q) ||
                          (c.nombre || "").toLowerCase().includes(q) ||
                          c.phone.toLowerCase().includes(q)
                        );
                      })
                      .map((c) => (
                        <tr key={c.id}>
                          <td className="p-3 font-mono">
                            {c.cedula ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                {c.cedula}
                              </span>
                            ) : (
                              <span className="text-slate-400">Solo teléfono</span>
                            )}
                          </td>
                          <td className="p-3 font-semibold text-white">
                            {c.nombre || "Sin nombre"}
                            {c.birth_date && <p className="mt-0.5 font-normal text-slate-400">Cumpleaños {c.birth_date.slice(8, 10)}/{c.birth_date.slice(5, 7)}</p>}
                          </td>
                          <td className="p-3 font-mono text-slate-300">
                            {c.contact_phone || (isStorefrontPhone(c.phone) ? "Tienda web" : c.phone.startsWith("ced_") ? "Sin WhatsApp aún" : `+${c.phone}`)}
                          </td>
                          <td className="p-3 text-slate-400">
                            {[c.ciudad, c.direccion, c.correo].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className="p-3 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => startEditCustomer(c)}
                              className="text-sky-400 hover:underline cursor-pointer"
                            >
                              Editar / Cédula
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteCustomer(c.id)}
                              className="text-red-400 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: LIVE SIMULATOR CONNECTED TO POSTGRES */}
        {tab === "sim" && (
          <div className="grid md:grid-cols-2 gap-4 items-start">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Simulador Multicliente en Vivo</h2>
                <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-emerald-400">
                  Paso: {simStep}
                </span>
              </div>
              <p className="text-slate-400">
                Cambia entre varios clientes simultáneos para probar conversaciones independientes contra PostgreSQL (turnos en fila, cédulas recurrentes, stock y mensajes en <strong>Inbox en Vivo</strong>).
              </p>

              {/* Multi-customer selector */}
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-emerald-400" />
                    ¿Quién escribe ahora?
                  </span>
                  <span className="font-mono text-slate-400">Tel: {simPhone}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DEMO_CUSTOMERS.map((c) => {
                    const count = simThreads[c.phone]?.messages.length || 0;
                    const active = simPhone === c.phone;
                    return (
                      <button
                        key={c.phone}
                        type="button"
                        onClick={() => {
                          setSimPhone(c.phone);
                          setSimDrawer(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border font-medium cursor-pointer ${
                          active
                            ? "bg-emerald-500 text-slate-950 border-emerald-400 font-semibold"
                            : "bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500"
                        }`}
                      >
                        {c.name}
                        {count > 0 ? ` (${count})` : ""}
                      </button>
                    );
                  })}
                  {Object.keys(simThreads)
                    .filter((p) => !DEMO_CUSTOMERS.some((c) => c.phone === p))
                    .map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setSimPhone(p);
                          setSimDrawer(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border font-mono cursor-pointer ${
                          simPhone === p
                            ? "bg-emerald-500 text-slate-950 border-emerald-400 font-semibold"
                            : "bg-slate-900 text-slate-300 border-slate-700"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = customSimPhone.replace(/[^0-9]/g, "");
                    if (cleaned.length < 7) return;
                    setSimPhone(cleaned);
                    setCustomSimPhone("");
                    setSimDrawer(null);
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={customSimPhone}
                    onChange={(e) => setCustomSimPhone(e.target.value)}
                    placeholder="Otro # simulado (ej. 573105551234)"
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                  >
                    Usar número
                  </button>
                </form>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => sendSim({ textBody: "Buenas", resetSession: true })}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                >
                  ▶ Iniciar chat como {activeSimCustomerName}
                </button>
                <button
                  onClick={() => {
                    updateSimThread(simPhone, () => ({
                      messages: [],
                      step: "INICIO",
                      pendingOrderId: null,
                    }));
                    sendSim({ textBody: "hola" });
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 cursor-pointer"
                >
                  Reiniciar (&ldquo;Hola&rdquo;)
                </button>
              </div>

              {/* Shareable public demo link */}
              <div className="p-3 rounded-xl border border-sky-500/30 bg-sky-500/5 space-y-2">
                <div className="font-semibold text-sky-300">
                  Enlace público para que otras personas prueben este bot
                </div>
                <p className="text-slate-400">
                  Envía este link por WhatsApp a socios o clientes piloto. Cada navegador genera un teléfono distinto automáticamente.
                </p>
                <div className="flex items-center gap-2 flex-wrap">
                  <code className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-sky-300 font-mono">
                    /demo/{biz.slug}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/demo/${biz.slug}`;
                      navigator.clipboard?.writeText(url);
                      notify("Enlace de demo copiado al portapapeles");
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copiar link
                  </button>
                  <Link
                    href={`/demo/${biz.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Abrir demo pública
                  </Link>
                </div>
              </div>

              {pendingSimOrderId && (
                <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
                  <div className="font-semibold text-emerald-300">
                    Pedido pendiente de {activeSimCustomerName}
                  </div>
                  <button
                    onClick={simulateSimPayment}
                    className="w-full py-2 rounded-lg bg-emerald-500 text-slate-950 font-semibold cursor-pointer"
                  >
                    ⚡ Simular Pago Aprobado (Webhook)
                  </button>
                </div>
              )}

              <div className="pt-2 border-t border-slate-800 space-y-1.5 text-slate-300">
                <div className="font-semibold text-white">Prueba multicliente en 3 pasos:</div>
                <div>1. Reserva un turno o haz un pedido con <strong>Cliente 1 (Ana)</strong>.</div>
                <div>2. Cambia arriba a <strong>Cliente 2 (Carlos)</strong> y reserva otro turno o pedido sin borrar el anterior.</div>
                <div>3. Revisa <strong>Turnos</strong>, <strong>Pedidos</strong> e <strong>Inbox en Vivo</strong> para ver todos los clientes juntos.</div>
              </div>
            </div>

            <div className="relative bg-slate-900 border-2 border-slate-800 rounded-3xl h-[540px] flex flex-col overflow-hidden">
              <div className="p-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">{biz.name} · Prueba de Embudo</div>
                  <div className="text-[11px] text-slate-400">
                    Simulando a: <span className="text-emerald-300 font-medium">{activeSimCustomerName}</span> ({simPhone})
                  </div>
                </div>
                <span className="text-emerald-400">
                  {simTyping ? "escribiendo..." : "En línea"}
                </span>
              </div>
              <div ref={simMessagesRef} className="flex-1 p-3 space-y-2.5 overflow-y-auto">
                {simMessages.length === 0 && !simTyping && (
                  <div className="text-center text-xs text-slate-500 mt-10">
                    Pulsa <strong>▶ Iniciar Demo como cliente nuevo</strong> o escribe cualquier saludo abajo.
                  </div>
                )}
                {simMessages.map((m, idx) => (
                  <div key={idx} className={`flex ${m.from === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl text-xs overflow-hidden ${
                        m.from === "user"
                          ? "bg-emerald-600 text-white px-3 py-2"
                          : "bg-slate-800 text-slate-100 border border-slate-700"
                      }`}
                    >
                      <ProductImage
                        src={m.imageUrl}
                        fallback={m.imageFallback}
                        alt={m.from === "user" ? "Comprobante de pago simulado" : "Producto"}
                        className={m.from === "user"
                          ? "w-48 h-36 mb-1 rounded-lg bg-emerald-700 object-contain"
                          : "w-full max-h-44 object-cover border-b border-slate-700"}
                      />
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
                        {m.ctaUrl && (
                          <a href={m.ctaUrl.url} target="_blank" rel="noreferrer" className="mt-2 block text-emerald-300 underline">
                            {m.ctaUrl.label}
                          </a>
                        )}
                        {m.createdAt && (
                          <div className="text-[10px] opacity-65 text-right mt-1">
                            {formatBogotaTime(m.createdAt)}
                          </div>
                        )}
                      </div>
                      {m.buttons && m.buttons.length > 0 && (
                        <div className="border-t border-slate-700 divide-y divide-slate-700">
                          {m.buttons.filter(({ id }) => !id.startsWith("CARRITO_CANTIDAD_")).map((b) => b.id.startsWith("CARRITO_SUMAR_") ? (
                            <CartQuantityAction
                              key={`${simPhone}:${b.id}`}
                              title={b.title}
                              disabled={simTyping}
                              onAdd={(quantity) => sendSim({
                                interactiveId: b.id,
                                cartQuantity: quantity,
                                textBody: quantity === 1 ? b.title : `Agregar ${quantity} unidades al carrito`,
                              })}
                            />
                          ) : (
                            <button
                              key={b.id}
                              onClick={() => sendSim({ interactiveId: b.id, label: b.title })}
                              className="w-full py-2 px-3 text-emerald-400 hover:bg-slate-700/60 font-medium cursor-pointer"
                            >
                              {b.title}
                            </button>
                          ))}
                        </div>
                      )}
                      {m.list && (
                        <button
                          onClick={() => setSimDrawer(m.list!)}
                          className="w-full py-2 px-3 border-t border-slate-700 text-emerald-400 hover:bg-slate-700/60 font-medium cursor-pointer"
                        >
                          ☰ {m.list.buttonLabel}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {simTyping && (
                  <div className="flex justify-start">
                    <div className="bg-slate-800 border border-slate-700 rounded-2xl px-3.5 py-2.5 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" />
                    </div>
                  </div>
                )}
              </div>

              {({
                CHECKOUT_CEDULA: "1098765432",
                CHECKOUT_CEDULA_CONFIRMAR: "1098765432",
                CHECKOUT_CELULAR: "3001234567",
                CHECKOUT_CELULAR_CONFIRMAR: "3001234567",
                BUSCAR_CEDULA: "1098765432",
                BUSCAR_CELULAR: "3001234567",
                CHECKOUT_NOMBRE: "Carlos Demo",
                CHECKOUT_CORREO: "carlos@demo.com",
                CHECKOUT_CIUDAD: "Bogotá",
                CHECKOUT_DIRECCION: "Calle 45 #12-30",
                TURNO_NOMBRE: "Carlos Demo",
              } as Record<string, string>)[simStep] && (
                <div className="px-3 py-1.5 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    Dato solicitado: {simStep.replace("CHECKOUT_", "").replace("TURNO_", "").replace("BUSCAR_", "")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(simStep === "CHECKOUT_DIRECCION" || simStep === "CHECKOUT_CIUDAD") && (
                      <button
                        type="button"
                        onClick={() => {
                          const baseLat = biz.store_lat ?? 6.2442;
                          const baseLng = biz.store_lng ?? -75.5812;
                          sendSim({
                            label: "📍 Ubicación GPS enviada",
                            location: {
                              lat: Number((baseLat + 0.016).toFixed(6)),
                              lng: Number((baseLng + 0.014).toFixed(6)),
                              address: "Cra 43A #14-50 (Ubicación GPS)",
                            },
                          });
                        }}
                        className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 cursor-pointer"
                      >
                        📍 Simular GPS
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const sample = ({
                          CHECKOUT_CEDULA: "1098765432",
                          CHECKOUT_CEDULA_CONFIRMAR: "1098765432",
                          CHECKOUT_CELULAR: "3001234567",
                          CHECKOUT_CELULAR_CONFIRMAR: "3001234567",
                          BUSCAR_CEDULA: "1098765432",
                          BUSCAR_CELULAR: "3001234567",
                          CHECKOUT_NOMBRE: "Carlos Demo",
                          CHECKOUT_CORREO: "carlos@demo.com",
                          CHECKOUT_CIUDAD: "Medellín",
                          CHECKOUT_DIRECCION: "Calle 10 #43-20",
                          TURNO_NOMBRE: "Carlos Demo",
                        } as Record<string, string>)[simStep];
                        if (sample) sendSim({ textBody: sample });
                      }}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-400 cursor-pointer"
                    >
                      Autocompletar ejemplo
                    </button>
                  </div>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const textBody = simInput.trim();
                  if (simSendingRef.current || (!textBody && !activeSimReceipt)) return;
                  setSimInput("");
                  sendSim({ textBody, receiptImageUrl: activeSimReceipt?.imageUrl });
                }}
                className="p-2.5 bg-slate-950 border-t border-slate-800 space-y-2"
              >
                {activeSimReceipt && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-800 px-3 py-1.5 text-xs">
                    <span className="truncate">{activeSimReceipt.name}</span>
                    <button
                      type="button"
                      aria-label="Quitar comprobante"
                      disabled={simTyping}
                      onClick={() => setSimReceipt(null)}
                      className="shrink-0 text-slate-300 hover:text-white"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  {awaitingSimReceipt && (
                    <>
                      <input
                        ref={simReceiptInputRef}
                        aria-label="Imagen del comprobante"
                        type="file"
                        accept={SIM_RECEIPT_TYPES.join(",")}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.currentTarget.files?.[0];
                          e.currentTarget.value = "";
                          if (!file) return;
                          if (!SIM_RECEIPT_TYPES.includes(file.type) || file.size === 0 || file.size > SIM_RECEIPT_MAX_BYTES) {
                            notify("Adjunta una imagen JPG, PNG o WEBP de hasta 5 MB.");
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === "string") {
                              setSimReceipt({ phone: simPhone, name: file.name, imageUrl: reader.result });
                            }
                          };
                          reader.onerror = () => notify("No se pudo leer la imagen.");
                          reader.readAsDataURL(file);
                        }}
                      />
                      <button
                        type="button"
                        aria-label="Adjuntar comprobante"
                        title="Adjuntar comprobante"
                        disabled={simTyping}
                        onClick={() => simReceiptInputRef.current?.click()}
                        className="shrink-0 rounded-full border border-slate-700 p-2 text-emerald-300 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Paperclip className="size-4" />
                      </button>
                    </>
                  )}
                  <input
                    value={simInput}
                    onChange={(e) => setSimInput(e.target.value)}
                    placeholder={awaitingSimReceipt
                      ? "Escribe la referencia del pago..."
                      : simStep === "CARRITO_CANTIDAD"
                        ? "Escribe la cantidad, por ejemplo 3"
                        : "Escribe respuesta (nombre, ciudad, 'hola')..."}
                    className="min-w-0 flex-1 px-3 py-2 rounded-full bg-slate-900 border border-slate-700 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={simTyping}
                    className="px-3.5 py-2 rounded-full bg-emerald-500 text-slate-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
                  >
                    Enviar
                  </button>
                </div>
              </form>

              {simDrawer && (
                <div className="absolute inset-0 bg-black/60 flex items-end z-10">
                  <div className="w-full bg-slate-900 border-t border-slate-700 rounded-t-2xl p-3 space-y-2 max-h-[70%] overflow-y-auto">
                    <div className="flex justify-between items-center text-xs font-semibold">
                      <span>{simDrawer.sectionTitle}</span>
                      <button onClick={() => setSimDrawer(null)} className="text-slate-400 cursor-pointer">
                        Cerrar
                      </button>
                    </div>
                    {simDrawer.rows.map(({ id, title, description }) => {
                      const product = products.find((product) => id === `PROD_${product.id}`);
                      return (
                        <button
                          key={id}
                          onClick={() => {
                            setSimDrawer(null);
                            sendSim({ interactiveId: id, label: title });
                          }}
                          className="flex w-full items-center justify-between gap-3 text-left p-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500 text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-white">{title}</div>
                            <div className="text-slate-400">{description}</div>
                          </div>
                          {product && (
                            <ProductImage
                              src={product.image_url}
                              fallback={demoProductImages.get(product.name)}
                              alt=""
                              className="w-20 h-12 shrink-0 rounded-md border border-slate-700 object-cover"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {tab === "orders" && receiptOrder?.receipt_id && (
        <OrderReceiptDialog
          key={receiptOrder.receipt_id}
          order={receiptOrder}
          imageUrl={`/api/tienda/${encodeURIComponent(biz.slug)}/comprobante/${receiptOrder.receipt_id}`}
          currency={biz.currency}
          onClose={() => setReceiptOrderId(null)}
          onConfirm={async () => {
            const confirmed = await updateOrderStatus(receiptOrder.id, "paid");
            if (confirmed) setReceiptOrderId(null);
            return confirmed;
          }}
        />
      )}
      {tab === "orders" && invoiceOrderId && (
        <InvoicePreviewDialog key={invoiceOrderId} orderId={invoiceOrderId}
          src={`/dashboard/facturas/${invoiceOrderId}?${new URLSearchParams({ businessId: biz.id, vista: "modal" })}`}
          onClose={() => setInvoiceOrderId(null)} />
      )}
      {tab === "orders" && orderDeletion && (
        <DeleteOrdersDialog business={biz} target={orderDeletion} onClose={() => setOrderDeletion(null)} onDeleted={ordersDeleted} />
      )}
      {mapOrder && mapOrder.customer_data?.customer_lat && mapOrder.customer_data?.customer_lng && (
        <OsmRouteModal
          storeLat={biz.store_lat}
          storeLng={biz.store_lng}
          storeName={biz.name}
          customerLat={Number(mapOrder.customer_data.customer_lat)}
          customerLng={Number(mapOrder.customer_data.customer_lng)}
          customerName={mapOrder.customer_data.nombre || mapOrder.customer_phone}
          customerAddress={`${mapOrder.customer_data.ciudad || ""} ${mapOrder.customer_data.direccion || ""}`}
          distanceKm={mapOrder.customer_data.distance_km}
          onClose={() => setMapOrder(null)}
        />
      )}
    </div>
  );
}
