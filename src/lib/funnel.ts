import { randomUUID } from "node:crypto";
import { after } from "next/server";
import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import { digitalAccessLabel, digitalAccessPath, digitalDeliveryKinds, type DigitalAccess } from "./digital-delivery";
import { productDigitalDelivery, snapshotDigitalDelivery, type DigitalDeliveryFields } from "./digital-delivery-server";
import { formatMoney } from "./currency";
import { cartItemKey, itemSubtotal, orderItemLabel, orderItemOptions, orderProductNames, resolveOrderItem, type CartItem, type OrderItem } from "./order-items";
import { invalidOrderObservations, parseOrderObservations } from "./order-observations";
import { maxOrderCents, orderableQuantity, readOptionIds, type ProductOption } from "./product-options";
import { inboxReplyMessage } from "./inbox-replies";
import type { InvoiceDetails } from "./invoice-details";
import { orderReviewStep, readCheckoutReview, reviewAction, type CheckoutReview } from "./order-review";
import { checkoutTableStep, isLocalFulfillment, orderCompletedLabel, orderFulfillmentLabels, orderReadyLabel, type OrderFulfillment } from "./order-fulfillment";
import { tableIdPattern } from "./restaurant-table";
import { appendTableBillRound, lockOpenTableBill, markTableBillRequested } from "./table-bills-server";
import {
  paymentMethodLabel,
  transferProviderLabels,
  transferProviders,
  type PaymentMethod,
  type TransferAccounts,
  type TransferProvider,
} from "./payment-methods";
import { isStorefrontPhone, storefrontCheckoutAction, storefrontReply, type StorefrontMessageUi } from "./storefront-channel";
import { groupStorefrontProducts, readStorefrontCategoryAction, storefrontCategoryAction, type StorefrontCatalogView } from "./storefront-catalog";
import {
  calculateDeliveryRoute,
  calculateDistanceShippingCost,
  geocodeAddress,
  getBogotaNow,
} from "./geo";
import {
  getAvailableTimeSlots,
  getEffectiveShopStatus,
  getNextWorkDaysForBusiness,
  getQueueForDate,
  parseClosedDates,
} from "./appointments";
import { orderWompiCheckoutUrl } from "./wompi";
import { publishOrderReceipt } from "./share-order-receipt";
import { advisorInboxPath, notifyAdvisorMessage, notifyAdvisorWaiting, notifyOrderCreated } from "./panel-push";
import {
  OutboundUiMessage,
  WhatsAppSendConfig,
  buildWhatsAppConfig,
  sendWhatsAppButtons,
  sendWhatsAppCtaUrl,
  sendWhatsAppDocument,
  sendWhatsAppList,
  sendWhatsAppText,
  sendWhatsAppTypingIndicator,
} from "./whatsapp";

export interface BusinessRow {
  id: string;
  name: string;
  slug?: string;
  phone_number_id: string | null;
  access_token: string | null;
  messaging_provider?: "meta" | "twilio";
  twilio_account_sid?: string | null;
  twilio_auth_token?: string | null;
  twilio_whatsapp_from?: string | null;
  alert_phone: string | null;
  subscription_status: "active" | "trial" | "suspended";
  expires_at: string | null;
  demo_profile?: string | null;
  welcome_message: string;
  faq_text: string;
  human_handoff_text: string;
  currency?: string;
  shipping_mode?: "fixed" | "on_delivery" | "zones" | "distance";
  shipping_cost: string;
  shipping_zones?: string | null;
  store_lat?: number | null;
  store_lng?: number | null;
  store_address?: string | null;
  invoice_details?: InvoiceDetails;
  price_per_km?: string;
  min_shipping_cost?: string;
  payment_instructions: string;
  transfer_accounts?: TransferAccounts;
  cash_on_delivery_enabled?: boolean;
  work_start_hour?: number;
  work_end_hour?: number;
  slot_interval_minutes?: number;
  work_days?: string;
  appointment_mode?: "queue" | "slots";
  shop_status?: "open" | "lunch" | "paused" | "closed";
  lunch_enabled?: boolean;
  lunch_start?: string | null;
  lunch_end?: string | null;
  closed_dates?: string | null;
  same_day_only?: boolean;
  barbers_count?: number;
  wompi_enabled?: boolean;
  wompi_public_key?: string | null;
  wompi_integrity_secret?: string | null;
  wompi_events_secret?: string | null;
  delivery_tracking_enabled?: boolean;
  enable_digital?: boolean;
  enable_physical?: boolean;
  enable_appointments?: boolean;
}

interface ServiceRow {
  id: string;
  name: string;
  price: string;
  duration_minutes: number;
  short_desc: string;
  long_desc: string;
  image_url: string | null;
  active: boolean;
}

interface CustomerRow {
  id: string;
  phone: string;
  cedula: string | null;
  nombre: string | null;
  correo: string | null;
  ciudad: string | null;
  direccion: string | null;
  lat: number | null;
  lng: number | null;
}

function resolveCustomerPhoneKey(fallbackPhone: string, contactPhone?: string): string {
  if (isStorefrontPhone(fallbackPhone)) return fallbackPhone;
  const digits = (contactPhone || "").replace(/[^0-9]/g, "");
  if (!digits) return fallbackPhone;
  if (digits.length === 10 && digits.startsWith("3")) return `57${digits}`;
  return digits;
}

async function upsertCustomer(
  businessId: string,
  phone: string,
  data: Partial<Omit<CustomerRow, "id" | "phone">>
) {
  await query(
    `INSERT INTO customers (business_id, phone, cedula, nombre, correo, ciudad, direccion, lat, lng, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (business_id, phone)
     DO UPDATE SET
       cedula = COALESCE(NULLIF(EXCLUDED.cedula, ''), customers.cedula),
       nombre = COALESCE(NULLIF(EXCLUDED.nombre, ''), customers.nombre),
       correo = COALESCE(NULLIF(EXCLUDED.correo, ''), customers.correo),
       ciudad = COALESCE(NULLIF(EXCLUDED.ciudad, ''), customers.ciudad),
       direccion = COALESCE(NULLIF(EXCLUDED.direccion, ''), customers.direccion),
       lat = COALESCE(EXCLUDED.lat, customers.lat),
       lng = COALESCE(EXCLUDED.lng, customers.lng),
       updated_at = NOW()`,
    [
      businessId,
      phone,
      data.cedula || null,
      data.nombre || null,
      data.correo || null,
      data.ciudad || null,
      data.direccion || null,
      data.lat ?? null,
      data.lng ?? null,
    ]
  );
}

interface ShippingZone {
  label: string;
  cost: number;
}

function parseShippingZones(raw?: string | null): ShippingZone[] {
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const sepIdx = line.lastIndexOf("=");
      const altIdx = sepIdx >= 0 ? sepIdx : line.lastIndexOf(":");
      if (altIdx <= 0) return null;
      const label = line.slice(0, altIdx).trim();
      const cost = Number(line.slice(altIdx + 1).replace(/[^0-9.]/g, ""));
      if (!label || Number.isNaN(cost)) return null;
      return { label, cost };
    })
    .filter((z): z is ShippingZone => z !== null);
}

interface SavedMenuPrompt {
  kind: "buttons" | "list";
  body: string;
  buttons?: Array<{ id: string; title: string }>;
  buttonLabel?: string;
  sectionTitle?: string;
  rows?: Array<{ id: string; title: string; description?: string }>;
}

interface SessionRow {
  id: string;
  business_id: string;
  phone: string;
  contact_name: string | null;
  step: string;
  selected_product_id: string | null;
  captured_data: Record<string, string>;
  cart_items: CartItem[];
  bot_paused: boolean;
  advisor_requested_at?: string | null;
  advisor_media_started_at?: string | null;
  inbox_cleared_at?: string | null;
}

interface ProductRow extends DigitalDeliveryFields {
  id: string;
  name: string;
  type: "digital" | "fisico";
  price: string;
  stock: number;
  track_stock: boolean;
  short_desc: string;
  long_desc: string;
  image_url: string | null;
  active: boolean;
  order_options?: ProductOption[];
}

const cartButtons = [
  { id: "CAT_FISICO", title: "Agregar más" },
  { id: "CARRITO_CONFIRMAR", title: "Confirmar pedido" },
  { id: "CARRITO_EDITAR", title: "Quitar productos" },
];

const withoutTableButton = { id: "CHECKOUT_SIN_MESA", title: "Sin mesa" };
const fulfillmentButtons = [
  { id: "CHECKOUT_DOMICILIO", title: "A domicilio" },
  { id: "CHECKOUT_LOCAL", title: orderFulfillmentLabels.pickup },
  { id: "CHECKOUT_COMER_LOCAL", title: orderFulfillmentLabels.dine_in },
];
const tableActionPrefix = "CHECKOUT_ELEGIR_MESA_";
const tablePagePrefix = "CHECKOUT_MESAS_PAGINA_";
const tableNameOrder = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

async function sendCheckoutTables(businessId: string, config: WhatsAppSendConfig, phone: string, page = 0, notice = "") {
  const { rows: tables } = await query<{ id: string; name: string }>(
    "SELECT id, name FROM restaurant_tables WHERE business_id = $1 AND active",
    [businessId],
  );
  const prefix = notice ? `${notice}\n\n` : "";
  if (!tables.length) {
    return sendWhatsAppButtons(config, phone, `${prefix}Puedes continuar sin mesa.`, [withoutTableButton]);
  }

  tables.sort((a, b) => tableNameOrder.compare(a.name, b.name) || a.id.localeCompare(b.id));
  // WhatsApp admite diez opciones. En una lista paginada se reservan tres para navegación y Sin mesa.
  const pageSize = tables.length <= 9 ? 9 : 7;
  const pages = Math.ceil(tables.length / pageSize);
  const currentPage = Math.min(page, pages - 1);
  const offset = currentPage * pageSize;
  const showFullDescription = config.provider === "meta" && !isStorefrontPhone(phone);
  const rows = [withoutTableButton, ...tables.slice(offset, offset + pageSize).map(({ id, name }) => ({
    id: `${tableActionPrefix}${id}`,
    title: name,
    ...(showFullDescription && name.length > 24 ? { description: name } : {}),
  }))];
  if (currentPage > 0) rows.push({ id: `${tablePagePrefix}${currentPage - 1}`, title: "Mesas anteriores" });
  if (currentPage + 1 < pages) rows.push({ id: `${tablePagePrefix}${currentPage + 1}`, title: "Más mesas" });
  const pagination = pages > 1 ? `\nPágina ${currentPage + 1} de ${pages}.` : "";
  return sendWhatsAppList(config, phone, `${prefix}Elige tu mesa o selecciona «Sin mesa».${pagination}`, "Ver mesas", "Mesas del local", rows);
}

async function loadCartLines(businessId: string, items: CartItem[], client?: PoolClient, lockStock = false) {
  if (!items.length) return [];
  const sql = `SELECT id, name, price, stock, track_stock, active, order_options FROM products
               WHERE business_id = $1 AND type = 'fisico' AND id = ANY($2::uuid[])
               ORDER BY id`;
  const params = [businessId, items.map((item) => item.productId)];
  const products = client
    ? await client.query<ProductRow>(`${sql} ${lockStock ? "FOR UPDATE" : "FOR SHARE"}`, params)
    : await query<ProductRow>(sql, params);
  const byId = new Map(products.rows.map((product) => [product.id, product]));
  const quantities = new Map<string, number>();
  for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  return items.map((item) => {
    const product = byId.get(item.productId);
    const resolved = product && resolveOrderItem(product, item);
    const stock = product?.active ? orderableQuantity(product) : 0;
    return {
      ...item,
      name: product?.name ?? "Producto retirado",
      unitPrice: resolved?.unitPrice ?? Number(product?.price ?? 0),
      options: resolved?.options,
      stock,
      trackStock: product?.track_stock ?? false,
      missingOptions: Boolean(product && !resolved),
      unavailable: !resolved || stock < (quantities.get(item.productId) ?? 0),
    };
  });
}

async function changeCart(
  businessId: string,
  sessionId: string,
  productId: string,
  quantityChange: number,
  waMessageId?: string,
  fromQuantityPrompt = false,
  optionIds: string[] = [],
) {
  return withTransaction(async (client) => {
    const { rows: [current] } = await client.query<Pick<SessionRow, "cart_items" | "step" | "selected_product_id">>(
      "SELECT cart_items, step, selected_product_id FROM sessions WHERE id = $1 AND business_id = $2 FOR UPDATE",
      [sessionId, businessId]
    );
    if (!current) return "No se pudo abrir tu carrito.";
    if (fromQuantityPrompt && (current.step !== "CARRITO_CANTIDAD" || current.selected_product_id !== productId)) {
      return "La selección de cantidad ya terminó.";
    }
    if (waMessageId) {
      const action = await client.query(
        `UPDATE messages SET msg_type = 'cart_action'
         WHERE business_id = $1 AND session_id = $2 AND wa_message_id = $3 AND direction = 'inbound'
           AND NOT EXISTS (SELECT 1 FROM messages WHERE session_id = $2 AND wa_message_id = $3
                           AND direction = 'inbound' AND msg_type = 'cart_action')`,
        [businessId, sessionId, waMessageId]
      );
      if (!action.rowCount) return "El carrito ya se actualizó con este mensaje.";
    }
    const cart = current.cart_items;
    const selected = { productId, quantity: quantityChange, ...(optionIds.length ? { optionIds } : {}) };
    const key = cartItemKey(selected);
    const previous = cart.find((item) => cartItemKey(item) === key);
    if (quantityChange > 0) {
      const [line] = await loadCartLines(businessId, [selected], client);
      if (line.missingOptions) return "Cambió una opción de ese producto. Vuelve a elegirlo en el catálogo.";
      const inCart = cart.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.quantity, 0);
      const available = Math.max(0, line.stock - inCart);
      if (available < quantityChange) {
        return available ? `Solo puedes sumar ${available} unidades de ese producto.` : "No hay más unidades disponibles de ese producto.";
      }
      if (previous) previous.quantity += quantityChange;
      else cart.push(selected);
    } else if (previous) {
      previous.quantity--;
    }
    await client.query(
      "UPDATE sessions SET cart_items = $2, step = 'CARRITO', selected_product_id = NULL WHERE id = $1",
      [sessionId, JSON.stringify(cart.filter((item) => item.quantity > 0))]
    );
    if (quantityChange === 1) return "Producto agregado al carrito.";
    return quantityChange > 0 ? `${quantityChange} unidades agregadas al carrito.` : "Unidad retirada del carrito.";
  });
}

export interface InboundInput {
  fromPhone: string;
  contactName?: string;
  textBody?: string;
  interactiveId?: string;
  cartQuantity?: number;
  cartOptionIds?: string[];
  observations?: string | null;
  location?: { lat: number; lng: number; address?: string };
  waMessageId?: string;
  dryRun?: boolean;
  publicDemo?: boolean;
  storefront?: true;
  storefrontAccountId?: string;
  receiptId?: string;
}

async function saveMessage(params: {
  businessId: string;
  sessionId: string;
  direction: "inbound" | "outbound";
  sender: "customer" | "bot" | "human";
  msgType: string;
  content: string;
  waMessageId?: string;
  ui?: StorefrontMessageUi;
}) {
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id, ui_payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.businessId,
      params.sessionId,
      params.direction,
      params.sender,
      params.msgType,
      params.content,
      params.waMessageId || null,
      params.ui ? JSON.stringify(params.ui) : null,
    ]
  );
}

async function updateSession(
  sessionId: string,
  fields: Partial<{
    step: string;
    selectedProductId: string | null;
    capturedData: Record<string, string>;
    botPaused: boolean;
  }>
) {
  const currentRes = await query<SessionRow>("SELECT * FROM sessions WHERE id = $1", [sessionId]);
  if (currentRes.rowCount === 0) return;
  const current = currentRes.rows[0];

  await query(
    `UPDATE sessions
     SET step = $2,
         selected_product_id = $3,
         captured_data = $4,
         bot_paused = COALESCE($5, bot_paused),
         advisor_requested_at = CASE WHEN $5 = FALSE AND phone NOT LIKE 'web:%' THEN NULL ELSE advisor_requested_at END,
         advisor_media_started_at = CASE WHEN $5 = FALSE THEN NULL ELSE advisor_media_started_at END,
         advisor_previous_pause = CASE WHEN $5 = FALSE THEN NULL ELSE advisor_previous_pause END,
         last_interaction = NOW()
     WHERE id = $1`,
    [
      sessionId,
      fields.step ?? current.step,
      fields.selectedProductId !== undefined ? fields.selectedProductId : current.selected_product_id,
      JSON.stringify(fields.capturedData ?? current.captured_data ?? {}),
      fields.botPaused ?? null,
    ]
  );
}

export async function processInboundMessage(
  business: BusinessRow,
  input: InboundInput
): Promise<{
  session: SessionRow;
  replies: OutboundUiMessage[];
  ignoredReason?: string;
  checkoutAccountRequired?: boolean;
}> {
  if (isStorefrontPhone(input.fromPhone) !== Boolean(input.storefront)) {
    return { session: {} as SessionRow, replies: [], ignoredReason: "Canal inválido" };
  }
  // Verificar suscripción del cliente SaaS
  if (business.subscription_status === "suspended") {
    return {
      session: {} as SessionRow,
      replies: [],
      ignoredReason: "Suscripción suspendida",
    };
  }
  if (business.expires_at && new Date(business.expires_at).getTime() < Date.now()) {
    return {
      session: {} as SessionRow,
      replies: [],
      ignoredReason: "Suscripción vencida",
    };
  }

  // Upsert sesión del cliente final
  const upsertRes = await query<SessionRow>(
    `INSERT INTO sessions (business_id, phone, contact_name)
     VALUES ($1, $2, $3)
     ON CONFLICT (business_id, phone)
     DO UPDATE SET
       contact_name = COALESCE(EXCLUDED.contact_name, sessions.contact_name),
       inbox_hidden = FALSE,
       last_interaction = NOW()
     RETURNING *`,
    [business.id, input.fromPhone, input.contactName || null]
  );
  const session = upsertRes.rows[0];

  const prevCountRes = await query<{ cnt: number }>(
    "SELECT COUNT(*)::int AS cnt FROM messages WHERE session_id = $1",
    [session.id]
  );
  const isFirstMessage = (prevCountRes.rows[0]?.cnt || 0) === 0;

  const userDisplayText = input.interactiveId
    ? `[Opción] ${input.textBody || input.interactiveId}`
    : input.location
    ? `📍 Ubicación (${input.location.lat.toFixed(5)}, ${input.location.lng.toFixed(5)}) ${input.location.address || ""}`
    : (input.textBody || "").trim();

  const newestHumanMessage = input.storefront && session.advisor_media_started_at && !input.receiptId
    ? (await query<{ sender: string }>(
      `SELECT m.sender FROM messages m WHERE m.session_id = $1 AND ${inboxReplyMessage}
       AND m.created_at >= $2 AND ($3::timestamptz IS NULL OR m.created_at > $3)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1`,
      [session.id, session.advisor_media_started_at, session.inbox_cleared_at ?? null],
    )).rows[0]
    : undefined;

  const inboundType = input.interactiveId ? "interactive" : "text";
  const FREE_TEXT_STEPS = new Set([
    "CARRITO_CANTIDAD",
    "BUSCAR_CEDULA",
    "BUSCAR_CELULAR",
    "CHECKOUT_CEDULA",
    "CHECKOUT_CEDULA_CONFIRMAR",
    "CHECKOUT_CELULAR",
    "CHECKOUT_CELULAR_CONFIRMAR",
    "REGISTRAR_CEDULA_ACTUAL",
    "REGISTRAR_CEDULA_CONFIRMAR",
    "CHECKOUT_NOMBRE",
    checkoutTableStep,
    "CHECKOUT_NOMBRE_LOCAL",
    "CHECKOUT_NOMBRE_RECOGIDA",
    "CHECKOUT_CORREO",
    "CHECKOUT_CIUDAD",
    "CHECKOUT_DIRECCION",
    "TURNO_NOMBRE",
  ]);
  const rawSavedOptions = (session.captured_data as Record<string, unknown>)?._options;
  const savedOptions: Array<{ id: string; title: string }> = Array.isArray(rawSavedOptions)
    ? rawSavedOptions.filter(
        (x): x is { id: string; title: string } =>
          Boolean(x && typeof x === "object" && "id" in x && "title" in x)
      )
    : [];
  const trimmedText = (input.textBody || "").trim();
  if (
    !input.interactiveId &&
    !input.location &&
    !session.bot_paused &&
    (!FREE_TEXT_STEPS.has(session.step) || (session.step === checkoutTableStep && !input.storefront && business.messaging_provider === "twilio")) &&
    savedOptions.length > 0
  ) {
    const numMatch = trimmedText.match(/^(?:opci[oó]n\s*)?(\d{1,2})[\uFE0F\u20E3.]*$/i);
    if (numMatch) {
      const idx = Number(numMatch[1]);
      if (idx >= 1 && idx <= savedOptions.length) {
        input = {
          ...input,
          interactiveId: savedOptions[idx - 1].id,
          textBody: savedOptions[idx - 1].title,
        };
      }
    }
  }

  if (input.storefront && !business.demo_profile && !input.storefrontAccountId && storefrontCheckoutAction(input.interactiveId)) {
    return { session, replies: [], checkoutAccountRequired: true };
  }

  await saveMessage({
    businessId: business.id,
    sessionId: session.id,
    direction: "inbound",
    sender: "customer",
    msgType: inboundType,
    content: userDisplayText || "(mensaje)",
    waMessageId: input.waMessageId,
    ui: input.receiptId ? { receiptId: input.receiptId } : undefined,
  });

  const waConfig = buildWhatsAppConfig(business, input.storefront || input.dryRun);

  const lower = (input.textBody || "").trim().toLowerCase();
  const isResetKeyword = [
    "hola",
    "ola",
    "buenas",
    "buenos dias",
    "buenos días",
    "buenas tardes",
    "buenas noches",
    "menu",
    "menú",
    "inicio",
    "reiniciar",
    "start",
    "info",
    "carta",
    "catalogo",
    "catálogo",
    "precios",
  ].includes(lower);

  if (input.interactiveId === "MODO_ASESOR" || (!input.interactiveId && ["asesor", "hablar con asesor", "hablar con un asesor"].includes(lower))) {
    const { rows: [waiting] } = await query<SessionRow>(
      `UPDATE sessions SET step = CASE WHEN $3 THEN step ELSE 'MODO_HUMANO' END,
         bot_paused = CASE WHEN $3 THEN bot_paused ELSE TRUE END, advisor_requested_at = NOW()
       WHERE id = $1 AND business_id = $2 AND advisor_requested_at IS NULL AND advisor_media_started_at IS NULL RETURNING *`,
      [session.id, business.id, Boolean(input.storefront)],
    );
    if (!waiting) return { session, replies: [] };

    const acknowledgment = input.storefront
      ? "Enviamos tu solicitud al negocio. Te avisaremos cuando un asesor la acepte. Puedes seguir con tu pedido mientras esperas."
      : business.human_handoff_text?.trim() || "Recibimos tu solicitud. Un asesor te responderá por aquí.";
    const sent = await sendWhatsAppText(waConfig, input.fromPhone, acknowledgment);
    await saveMessage({
      businessId: business.id, sessionId: session.id, direction: "outbound", sender: "bot",
      msgType: sent.msgType,
      content: sent.sendError ? `${sent.text}\n⚠️ [Error envío WhatsApp: ${sent.sendError}]` : sent.text,
      waMessageId: sent.waMessageId,
      ui: input.storefront ? storefrontReply(sent) : undefined,
    });

    if (!business.demo_profile && (input.storefront || (input.waMessageId && !input.dryRun))) {
      const ownerPhone = business.alert_phone?.replace(/[\s().-]/g, "").replace(/^\+/, "");
      const alertConfig = buildWhatsAppConfig(business);
      after(async () => {
        const notice = notifyAdvisorWaiting(business.id, session.id);
        const whatsapp = ownerPhone && /^[1-9]\d{6,14}$/.test(ownerPhone) && !alertConfig.dryRun
          ? sendWhatsAppText(alertConfig, ownerPhone,
              `💬 Un cliente pidió hablar con un asesor en *${business.name}*. Responde desde Inbox en Vivo:\n${new URL(advisorInboxPath(business.id, session.id), process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online")}`)
          : undefined;
        const [panelResult, phoneResult] = await Promise.allSettled([notice, whatsapp]);
        if (panelResult.status === "rejected" || phoneResult.status === "rejected" || phoneResult.value?.sendError) {
          console.warn("[Aviso de asesor] No se pudo entregar uno de los avisos", session.id);
        }
      });
    }
    return { session: waiting, replies: [sent] };
  }

  // Si está esperando comprobante y envió imagen/texto (sin pedir menú), confirmar recepción una vez y quedar en espera humana
  if (session.step === "ESPERANDO_COMPROBANTE" && !isResetKeyword && !input.interactiveId) {
    if (!waConfig.dryRun) {
      await sendWhatsAppTypingIndicator(waConfig, input.waMessageId);
      await new Promise((r) => setTimeout(r, 1200));
    }
    const ordRes = await query<{ id: string; total: string }>(
      `SELECT id, total FROM orders
       WHERE business_id = $1 AND session_id = $2 AND status = 'pending' AND paid_at IS NULL
         AND ($3::uuid IS NULL OR id = $3) AND (payment_method IS NULL OR payment_method = 'transfer')
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [business.id, session.id, session.captured_data?._receiptOrderId ?? null]
    );
    const pendingOrd = ordRes.rows[0];
    const ordTag = pendingOrd ? ` para tu *Pedido #${pendingOrd.id.slice(0, 8).toUpperCase()}*` : "";
    await updateSession(session.id, { step: "MODO_HUMANO", botPaused: true });
    const ackMsg = `✅ *¡Comprobante recibido${ordTag}!*\nUn asesor está validando tu pago en este momento. Apenas sea aprobado recibirás la confirmación por este chat.\n_(Escribe *menu* cuando quieras volver al bot)_`;
    const sentAck = await sendWhatsAppText(waConfig, input.fromPhone, ackMsg);
    await saveMessage({
      businessId: business.id,
      sessionId: session.id,
      direction: "outbound",
      sender: "bot",
      msgType: sentAck.msgType,
      content: sentAck.sendError ? `${ackMsg}\n⚠️ [Error envío WhatsApp: ${sentAck.sendError}]` : ackMsg,
      waMessageId: sentAck.waMessageId,
    });
    if (business.alert_phone && !waConfig.dryRun && pendingOrd) {
      await sendWhatsAppText(
        waConfig,
        business.alert_phone,
        `🧾 *Comprobante recibido* para *Pedido #${pendingOrd.id.slice(0, 8).toUpperCase()}* (${formatMoney(pendingOrd.total, business.currency)}) en *${business.name}*. Valídalo en Inbox / Pedidos.`
      );
    }
    return { session, replies: [sentAck] };
  }

  // Si está en modo humano y no pidió menú/reinicio, no responde el bot
  const explicitMenu = ["menu", "menú", "inicio", "reiniciar"].includes(lower);
  if (session.bot_paused && (!isResetKeyword || ((session.advisor_requested_at || session.advisor_media_started_at) && !explicitMenu))) {
    if (input.storefront && session.advisor_media_started_at && !input.receiptId && newestHumanMessage?.sender !== "customer") {
      after(async () => {
        await notifyAdvisorMessage(business.id, session.id).catch(() => console.error("[Aviso del panel] No se pudo avisar del mensaje"));
      });
    }
    return { session, replies: [], ignoredReason: "Bot pausado (atención humana)" };
  }

  // Simular lectura y estado "escribiendo..." con retraso humano en WhatsApp real
  if (!waConfig.dryRun) {
    await sendWhatsAppTypingIndicator(waConfig, input.waMessageId);
    await new Promise((r) => setTimeout(r, 1400));
  }

  const replies: OutboundUiMessage[] = [];
  const emit = async (
    promise: Promise<OutboundUiMessage & { waMessageId?: string }>,
    persistMenu = true,
    catalog?: StorefrontCatalogView,
  ) => {
    const out = await promise;
    const optionItems = out.buttons?.length
      ? out.buttons.map((b) => ({ id: b.id, title: b.title }))
      : out.list?.rows?.length
      ? out.list.rows.map((r) => ({ id: r.id, title: r.title }))
      : [];
    const savedMenu: SavedMenuPrompt | null = out.buttons?.length
      ? {
          kind: "buttons",
          body: out.text,
          buttons: out.buttons.map((b) => ({ id: b.id, title: b.title })),
        }
      : out.list?.rows?.length
      ? {
          kind: "list",
          body: out.text,
          buttonLabel: out.list.buttonLabel,
          sectionTitle: out.list.sectionTitle,
          rows: out.list.rows,
        }
      : null;
    const optionSummary = out.buttons?.length
      ? `\n[Botones: ${out.buttons.map((b) => b.title).join(" | ")}]`
      : out.list?.rows?.length
      ? `\n[${out.list.buttonLabel}: ${out.list.rows.map((r) => r.title).join(" | ")}]`
      : "";
    const errorNote = out.sendError ? `\n⚠️ [Error envío WhatsApp: ${out.sendError}]` : "";
    await saveMessage({
      businessId: business.id,
      sessionId: session.id,
      direction: "outbound",
      sender: "bot",
      msgType: out.msgType,
      content: `${out.text}${optionSummary}${errorNote}`,
      waMessageId: out.waMessageId,
      ui: input.storefront ? { ...storefrontReply(out), ...(catalog ? { catalog } : {}) } : undefined,
    });
    if (persistMenu) {
      await query(
        `UPDATE sessions
         SET captured_data = COALESCE(captured_data, '{}'::jsonb) || jsonb_build_object('_options', $2::jsonb, '_menu', $3::jsonb)
         WHERE id = $1`,
        [session.id, JSON.stringify(optionItems), JSON.stringify(savedMenu)]
      );
    }
    replies.push(out);
  };

  const orderReview = readCheckoutReview(session.step, session.captured_data?._order_review);
  const observationMessage = orderReview && !input.storefront && !input.interactiveId
    ? /^observaci(?:[oó]n|ones)\s*:([\s\S]*)$/i.exec(trimmedText)
    : null;
  if (orderReview && observationMessage) {
    const observations = parseOrderObservations(observationMessage[1]);
    if (observations === undefined) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, invalidOrderObservations), false);
    } else {
      const updated = await query(
        `UPDATE sessions
         SET captured_data = jsonb_set(captured_data, '{_order_review}', to_jsonb($2::text))
         WHERE id = $1 AND step = $3 AND NOT bot_paused AND captured_data->>'_order_review' = $4`,
        [session.id, JSON.stringify({ ...orderReview, observations }), orderReviewStep, session.captured_data._order_review]
      );
      if (updated.rowCount) {
        const acknowledgment = observations ? "Observación guardada." : "Observación eliminada.";
        await emit(sendWhatsAppText(waConfig, input.fromPhone, `${acknowledgment} Usa «Confirmar y enviar» para hacer el pedido.`), false);
      }
    }
    return { session, replies };
  }

  const sendWelcome = async () => {
    await updateSession(session.id, {
      step: "INICIO",
      selectedProductId: null,
      capturedData: {},
      botPaused: false,
    });

    const [typeCounts, serviceCountRes] = await Promise.all([
      query<{ type: "digital" | "fisico" }>(
        `SELECT DISTINCT type FROM products
         WHERE business_id = $1 AND active = TRUE AND (type = 'digital' OR NOT track_stock OR stock > 0)`,
        [business.id]
      ),
      query<{ cnt: number }>(
        "SELECT COUNT(*)::int AS cnt FROM services WHERE business_id = $1 AND active = TRUE",
        [business.id]
      ),
    ]);
    const allowDigital = business.enable_digital ?? true;
    const allowPhysical = business.enable_physical ?? true;
    const allowAppointments = business.enable_appointments ?? false;

    const hasDigital = allowDigital && typeCounts.rows.some((r) => r.type === "digital");
    const hasFisico = allowPhysical && typeCounts.rows.some((r) => r.type === "fisico");
    const hasServices = allowAppointments && (serviceCountRes.rows[0]?.cnt || 0) > 0;

    let initialButtons: Array<{ id: string; title: string }>;
    if ((hasServices || (!hasDigital && !hasFisico && allowAppointments)) && !hasDigital && !hasFisico) {
      initialButtons = [
        { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
        { id: "VER_FILA_TURNOS", title: "📊 Turno actual" },
        { id: "MODO_ASESOR", title: "💬 Hablar con asesor" },
      ];
    } else if (hasServices && hasFisico && !hasDigital) {
      initialButtons = [
        { id: "CAT_FISICO", title: "🛍️ Ver Productos" },
        { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
        { id: "MODO_ASESOR", title: "💬 Asesor" },
      ];
    } else if (hasServices && hasDigital && !hasFisico) {
      initialButtons = [
        { id: "CAT_DIGITAL", title: "💻 Ver Digitales" },
        { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
        { id: "MODO_ASESOR", title: "💬 Asesor" },
      ];
    } else if (hasServices && hasDigital && hasFisico) {
      initialButtons = [
        { id: "CAT_ALL_PRODS", title: "🛍️ Ver Productos" },
        { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
        { id: "MODO_ASESOR", title: "💬 Asesor" },
      ];
    } else if (hasFisico && !hasDigital) {
      initialButtons = [
        { id: "CAT_FISICO", title: "🍔 Ver Menú" },
        { id: "VER_FAQ_INICIO", title: "❓ Dudas y envíos" },
        { id: "MODO_ASESOR", title: "💬 Hablar con asesor" },
      ];
    } else if (hasDigital && !hasFisico) {
      initialButtons = [
        { id: "CAT_DIGITAL", title: "💻 Ver Catálogo" },
        { id: "VER_FAQ_INICIO", title: "❓ Dudas frecuentes" },
        { id: "MODO_ASESOR", title: "💬 Hablar con asesor" },
      ];
    } else {
      initialButtons = [
        { id: "CAT_DIGITAL", title: "Digitales" },
        { id: "CAT_FISICO", title: "Físicos" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ];
    }

    let welcomeText = business.welcome_message;
    if (
      !allowDigital &&
      !allowPhysical &&
      allowAppointments &&
      /tipo de producto te interesa/i.test(welcomeText)
    ) {
      welcomeText = `¡Hola! 👋 Bienvenido a *${business.name}*. ¿En qué podemos ayudarte hoy? Elige una opción:`;
    }

    if (session.cart_items.length) welcomeText += "\n\nEscribe *carrito* para retomar tu pedido.";
    await emit(sendWhatsAppButtons(waConfig, input.fromPhone, welcomeText, initialButtons));
  };

  const showCart = async (notice?: string) => {
    const { rows: [latest] } = await query<{ cart_items: CartItem[] }>(
      "SELECT cart_items FROM sessions WHERE id = $1",
      [session.id]
    );
    const lines = await loadCartLines(business.id, latest?.cart_items ?? []);
    await updateSession(session.id, { step: "CARRITO", selectedProductId: null });
    if (!lines.length) {
      await emit(sendWhatsAppButtons(
        waConfig, input.fromPhone, [notice, "Tu carrito está vacío."].filter(Boolean).join("\n\n"),
        [cartButtons[0], { id: "VOLVER_INICIO", title: "Menú principal" }]
      ));
      return;
    }
    let summary = [notice, "🛒 *Tu carrito*"].filter(Boolean).join("\n\n");
    for (const item of lines) {
      const line = `\n${orderItemLabel(item)} · ${formatMoney(itemSubtotal([item]), business.currency)}` +
        (item.missingOptions ? " (opciones no disponibles)" : item.unavailable ? " (revisa disponibilidad)" : "");
      if (summary.length + line.length > 800) {
        await emit(sendWhatsAppText(waConfig, input.fromPhone, summary), false);
        summary = line.trimStart();
      } else {
        summary += line;
      }
    }
    summary += `\n\nSubtotal: *${formatMoney(itemSubtotal(lines), business.currency)}*\nEl domicilio se calcula al finalizar el pedido.`;
    await emit(sendWhatsAppButtons(waConfig, input.fromPhone, summary, cartButtons));
  };

  const repeatOrder = /^REPETIR_PEDIDO_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(input.interactiveId ?? "");
  if (repeatOrder && input.storefront) {
    const { rows: [order] } = await query<{ type: "fisico" | "digital"; items: OrderItem[]; product_id: string; product_name: string }>(
      `SELECT o.type, o.items, o.product_id, p.name AS product_name
       FROM orders o JOIN products p ON p.id = o.product_id
       WHERE o.id = $1 AND o.session_id = $2 AND o.business_id = $3 AND NOT o.is_table_bill`,
      [repeatOrder[1], session.id, business.id]
    );
    if (!order) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "No encontré ese pedido en tu historial."), false);
      return { session, replies };
    }
    if (order.type === "digital") {
      const { rows: [product] } = await query<ProductRow>(
        "SELECT * FROM products WHERE id = $1 AND business_id = $2 AND active AND type = 'digital'",
        [order.product_id, business.id]
      );
      if (!product || business.enable_digital === false) {
        await emit(sendWhatsAppText(waConfig, input.fromPhone, `*${order.product_name}* ya no está disponible.`), false);
        return { session, replies };
      }
      await updateSession(session.id, { step: "DETALLE", selectedProductId: product.id });
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone,
        `*Repetir pedido*\n${product.name}\nPrecio actual: *${formatMoney(product.price, business.currency)}*`,
        [{ id: "COMPRAR_AHORA", title: "Comprar ahora" }, { id: "VOLVER_INICIO", title: "Menú principal" }],
        product.image_url || undefined
      ));
      return { session, replies };
    }
    if (business.enable_physical === false) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "Los productos de ese pedido ya no están disponibles."), false);
      return { session, replies };
    }
    const selections = new Map<string, CartItem>();
    for (const item of order.items) {
      const optionIds = item.options?.map(({ id }) => id);
      const key = cartItemKey({ productId: item.productId, optionIds });
      const quantity = (selections.get(key)?.quantity ?? 0) + item.quantity;
      selections.set(key, { productId: item.productId, quantity, ...(optionIds?.length ? { optionIds } : {}) });
    }
    const requested = selections.size ? [...selections.values()] : [{ productId: order.product_id, quantity: 1 }];
    const unavailable = await withTransaction(async (client) => {
      await client.query("SELECT id FROM sessions WHERE id = $1 FOR UPDATE", [session.id]);
      const lines = await loadCartLines(business.id, requested, client);
      const unavailable = lines.filter((line) => line.unavailable);
      if (unavailable.length) return unavailable;
      await client.query(
        "UPDATE sessions SET cart_items = $2, step = 'CARRITO', selected_product_id = NULL WHERE id = $1",
        [session.id, JSON.stringify(requested)]
      );
      return [];
    });
    if (unavailable.length) {
      const details = [...new Set(unavailable.map(({ name, stock, missingOptions }) =>
        `• ${name}: ${missingOptions ? "alguna opción ya no está disponible" : stock ? `quedan ${stock} unidades` : "agotado o retirado"}`
      ))].join("\n");
      await emit(sendWhatsAppText(waConfig, input.fromPhone,
        `Por ahora no puedo repetir todo el pedido.\n${details}\n\nPuedes elegir otros productos desde el catálogo.`
      ), false);
    } else {
      await showCart("Cargué los productos de tu pedido anterior. Revisa las cantidades y los precios actuales antes de confirmar.");
    }
    return { session, replies };
  }

  const isQueueKeyword = [
    "turno actual",
    "por cual turno van",
    "por cuál turno van",
    "en que turno van",
    "en qué turno van",
    "mi turno",
    "fila",
    "cola",
    "turnos",
  ].some((kw) => lower.includes(kw));

  const wantsAppointmentByText =
    !input.interactiveId &&
    business.enable_appointments &&
    !isQueueKeyword &&
    ["agendar", "turno", "cita", "reservar", "servicio"].some((kw) => lower.includes(kw));

  const isOrderStatusKeyword =
    !FREE_TEXT_STEPS.has(session.step) &&
    [
      "mi pedido",
      "como va mi pedido",
      "cómo va mi pedido",
      "estado de mi pedido",
      "estado del pedido",
      "rastrear pedido",
      "seguir pedido",
    ].some((kw) => lower.includes(kw));

  if (
    (input.interactiveId === "VER_MI_PEDIDO" || (!input.interactiveId && isOrderStatusKeyword)) &&
    (business.enable_physical !== false || business.enable_digital !== false)
  ) {
    const ordRes = await query<{
      id: string;
      status: string;
      total: string;
      payment_method: PaymentMethod | null;
      transfer_provider: TransferProvider | null;
      fulfillment_mode: OrderFulfillment | null;
      paid_at: string | null;
      driver_name: string | null;
      product_name: string;
      items: OrderItem[];
      type: "digital" | "fisico";
      digital_access: DigitalAccess | null;
    }>(
      `SELECT o.id, o.status, o.total, o.payment_method, o.transfer_provider, o.fulfillment_mode,
              o.paid_at, o.driver_name, o.items, p.name AS product_name, o.type,
              CASE WHEN d.token IS NOT NULL THEN jsonb_build_object('token', d.token, 'kind', d.kind) END AS digital_access
       FROM orders o
       JOIN products p ON p.id = o.product_id
       LEFT JOIN digital_order_deliveries d ON d.order_id = o.id AND o.paid_at IS NOT NULL
       WHERE o.business_id = $1 AND o.customer_phone = $2 AND o.status <> 'cancelled'
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [business.id, input.fromPhone]
    );
    if (ordRes.rowCount === 0) {
      await emit(
        sendWhatsAppButtons(waConfig, input.fromPhone, "No tienes pedidos recientes registrados.", [
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ])
      );
      return { session, replies };
    }
    const ord = ordRes.rows[0];
    const local = isLocalFulfillment(ord.fulfillment_mode);
    const statusLabels: Record<string, string> = {
      pending: "⏳ Pendiente de pago / confirmación",
      paid: "✅ Pagado / Confirmado",
      preparing: "🍳 En preparación en cocina",
      ready: `✅ ${orderReadyLabel(ord.fulfillment_mode)}`,
      on_the_way: "🛵 Domiciliario en camino",
      shipped: "🛵 Enviado / En camino",
      delivered: ord.type === "digital" ? "✅ Entrega digital disponible" : `✅ ${orderCompletedLabel(ord.fulfillment_mode)}`,
    };
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
    const trackLine = ord.type === "digital"
      ? ord.digital_access ? `\n${digitalAccessLabel(ord.digital_access.kind)}:\n${appBase}${digitalAccessPath(ord.digital_access)}` : ""
      : local || business.delivery_tracking_enabled !== false
        ? `\n📍 Seguimiento en vivo:\n${appBase}/pedido/${ord.id}`
        : "";
    const driverLine = ord.driver_name ? `\n🛵 Domiciliario: *${ord.driver_name}*` : "";
    const paymentLine = ord.payment_method
      ? `\nPago: *${paymentMethodLabel(ord.payment_method, ord.transfer_provider, ord.fulfillment_mode)}*${ord.payment_method === "cash" && !ord.paid_at ? " · pendiente de cobro" : ""}`
      : "";
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        `📦 *Pedido #${ord.id.slice(0, 8).toUpperCase()}*\nProductos: *${orderProductNames(ord.items, ord.product_name)}*\nTotal: ${formatMoney(ord.total, business.currency)}\nEstado: *${statusLabels[ord.status] || ord.status}*${paymentLine}${driverLine}${trackLine}`,
        [{ id: "VOLVER_INICIO", title: "Menú principal" }]
      )
    );
    return { session, replies };
  }

  // Consultar estado en vivo de la fila de turnos (incluso desde paso INICIO)
  if (
    (input.interactiveId === "VER_FILA_TURNOS" || (!input.interactiveId && isQueueKeyword)) &&
    business.enable_appointments !== false
  ) {
    const { dateStr: todayBogota } = getBogotaNow();
    const statusInfo = getEffectiveShopStatus(business);
    const queue = await getQueueForDate(business.id, business, todayBogota);
    const servingList = queue.servingList || (queue.current ? [queue.current] : []);
    const barbersCount = Math.max(1, Number(business.barbers_count ?? 1) || 1);
    const myTurn =
      servingList.find((s) => s.customer_phone === input.fromPhone) ||
      queue.waiting.find((w) => w.customer_phone === input.fromPhone);

    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
    const liveUrlLine = business.slug ? `\n📺 Fila en vivo: ${appBase}/turnos/${business.slug}` : "";

    let msg = `📊 *Estado de Turnos Hoy (${todayBogota})*\n`;
    msg += `Estado del punto: ${statusInfo.emoji} *${statusInfo.label}*\n`;
    const servingLabel =
      servingList.length === 0
        ? "*Ninguno todavía*"
        : servingList.length === 1
          ? `*Turno #${servingList[0].turn_number}* (${servingList[0].service_name})`
          : `*${servingList.map((s) => `#${s.turn_number}`).join(", ")}* (${servingList.length}/${barbersCount} sillas)`;
    msg += `🎙️ En atención ahora: ${servingLabel}`;
    msg += `\n👥 Turnos en espera: *${queue.waiting.length}*`;
    if (queue.waiting.length > 0 && statusInfo.status !== "closed") {
      msg += `\n⏱️ Espera aproximada si pides turno ahora: *~${queue.nextWaitMin} min* (${queue.nextEstimatedTime})`;
    }

    if (myTurn) {
      if (myTurn.status === "serving") {
        msg += `\n\n🔔 *¡TU TURNO (#${myTurn.turn_number}) ESTÁ EN ATENCIÓN AHORA!* Puedes pasar.`;
      } else {
        const wEntry = myTurn as (typeof queue.waiting)[number];
        msg += `\n\n🎫 Tu turno asignado: *#${myTurn.turn_number}* (${wEntry.service_name})`;
        msg += `\n⏳ Delante de ti: *${wEntry.ahead}* · Espera aprox: *~${wEntry.estimatedWaitMin} min* (${wEntry.estimatedTime})`;
      }
    }
    msg += liveUrlLine;

    const buttons = myTurn
      ? myTurn.status === "confirmed"
        ? [
            { id: `CANCELAR_MI_TURNO_${myTurn.id}`, title: "❌ Cancelar mi turno" },
            { id: "VOLVER_INICIO", title: "Menú principal" },
          ]
        : [{ id: "VOLVER_INICIO", title: "Menú principal" }]
      : [
          { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ];

    await emit(sendWhatsAppButtons(waConfig, input.fromPhone, msg, buttons));
    return { session, replies };
  }

  const cartChange = /^CARRITO_(SUMAR|QUITAR|CANTIDAD)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:_([0-9a-f_-]+))?$/.exec(input.interactiveId ?? "");
  const editCartPage = /^CARRITO_EDITAR(?:_(\d{1,6}))?$/.exec(input.interactiveId ?? "");
  if (business.enable_physical !== false) {
    if (cartChange) {
      const [, action, productId, optionKey] = cartChange;
      const optionIds = action === "QUITAR" ? readOptionIds(optionKey?.split("_")) : input.cartOptionIds;
      if (optionIds === null || (optionKey && action !== "QUITAR")) return { session, replies };
      if (action === "CANTIDAD") {
        const [product] = await loadCartLines(business.id, [{ productId, quantity: 1 }]);
        const inCart = session.cart_items.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.quantity, 0);
        const available = product.stock - inCart;
        if (available < 1) {
          await showCart("No hay más unidades disponibles de ese producto.");
          return { session, replies };
        }
        await updateSession(session.id, { step: "CARRITO_CANTIDAD", selectedProductId: productId });
        await emit(sendWhatsAppText(
          waConfig, input.fromPhone,
          `¿Cuántas unidades de *${product.name}* quieres agregar? Escribe un número del 1 al ${available} o escribe *carrito* para volver.`
        ));
        return { session, replies };
      }
      const quantityChange = action === "SUMAR" ? input.cartQuantity ?? 1 : -1;
      const notice = await changeCart(business.id, session.id, productId, quantityChange, input.waMessageId, false, optionIds);
      await showCart(notice);
      return { session, replies };
    }
    if (input.interactiveId === "CARRITO_VER" || (!input.interactiveId && lower === "carrito" &&
      (session.step === "CARRITO_CANTIDAD" || !FREE_TEXT_STEPS.has(session.step)))) {
      await showCart();
      return { session, replies };
    }
    if (session.step === "CARRITO_CANTIDAD" && session.selected_product_id && !input.interactiveId && !isResetKeyword) {
      const quantity = Number(trimmedText);
      if (!/^\d+$/.test(trimmedText) || !Number.isSafeInteger(quantity) || quantity < 1) {
        await emit(sendWhatsAppText(waConfig, input.fromPhone, "Escribe la cantidad en números enteros, por ejemplo *3*."));
        return { session, replies };
      }
      const notice = await changeCart(business.id, session.id, session.selected_product_id, quantity, input.waMessageId, true);
      await showCart(notice);
      return { session, replies };
    }
    if (editCartPage) {
      const lines = await loadCartLines(business.id, session.cart_items);
      if (!lines.length) {
        await showCart();
        return { session, replies };
      }
      const pageSize = 8;
      const page = Math.min(Number(editCartPage[1] ?? 0), Math.floor((lines.length - 1) / pageSize));
      const offset = page * pageSize;
      const rows = lines.slice(offset, offset + pageSize).map((item) => ({
        id: `CARRITO_QUITAR_${cartItemKey(item)}`,
        title: item.name,
        description: [item.missingOptions ? "Opciones no disponibles" : orderItemOptions(item), `Quitar una unidad · ${item.quantity} en el carrito`].filter(Boolean).join(" · "),
      }));
      if (page > 0) rows.push({ id: `CARRITO_EDITAR_${page - 1}`, title: "Anterior", description: "Ver más productos del carrito" });
      if (offset + pageSize < lines.length) rows.push({ id: `CARRITO_EDITAR_${page + 1}`, title: "Siguiente", description: "Ver más productos del carrito" });
      await emit(sendWhatsAppList(
        waConfig, input.fromPhone, "Elige un producto para quitar una unidad. Para volver al resumen, escribe *carrito*.",
        "Elegir producto", "Quitar del carrito", rows
      ));
      return { session, replies };
    }
  }

  // 1. Primer mensaje de un cliente nuevo, saludo natural, o botón de volver al inicio
  const looksLikeInvalidNumberAtMenu =
    session.step === "INICIO" &&
    !input.interactiveId &&
    savedOptions.length > 0 &&
    /^\d+$/.test(trimmedText);

  if (
    !wantsAppointmentByText &&
    !looksLikeInvalidNumberAtMenu &&
    (isFirstMessage ||
      isResetKeyword ||
      input.interactiveId === "VOLVER_INICIO" ||
      (session.step === "INICIO" && !input.interactiveId))
  ) {
    await sendWelcome();
    return { session, replies };
  }

  if (input.interactiveId === "CAT_ALL_PRODS") {
    const prodBtns: Array<{ id: string; title: string }> = [];
    if (business.enable_digital !== false) prodBtns.push({ id: "CAT_DIGITAL", title: "💻 Digitales" });
    if (business.enable_physical !== false) prodBtns.push({ id: "CAT_FISICO", title: "📦 Físicos" });
    prodBtns.push({ id: "VOLVER_INICIO", title: "⬅️ Menú" });
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        prodBtns.length > 1 ? "¿Qué tipo de productos quieres ver?" : "Vuelve al menú principal:",
        prodBtns
      )
    );
    return { session, replies };
  }

  const checkExistingActiveTurn = async (dateStr: string): Promise<boolean> => {
    const existingRes = await query<{
      id: string;
      turn_number: number;
      appointment_time: string;
      status: string;
      service_name: string;
    }>(
      `SELECT a.id, a.turn_number, a.appointment_time, a.status, s.name AS service_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.business_id = $1
         AND a.customer_phone = $2
         AND a.appointment_date = $3
         AND a.status IN ('confirmed', 'serving')
       LIMIT 1`,
      [business.id, input.fromPhone, dateStr]
    );
    if ((existingRes.rowCount || 0) === 0) return false;
    const ex = existingRes.rows[0];
    const buttons: Array<{ id: string; title: string }> = [
      { id: "VER_FILA_TURNOS", title: "📊 Ver mi turno" },
    ];
    if (ex.status === "confirmed") {
      buttons.push({ id: `CANCELAR_MI_TURNO_${ex.id}`, title: "❌ Cancelar turno" });
    }
    buttons.push({ id: "VOLVER_INICIO", title: "Menú principal" });

    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        `⚠️ *Ya tienes un turno activo para el ${dateStr}:*\n\n🎫 Turno: *#${ex.turn_number}* (${ex.status === "serving" ? "🎙️ ¡En silla ahora!" : "En espera"})\n✂️ Servicio: *${ex.service_name}*\n⏰ ${ex.appointment_time}\n\nSolo se permite *1 turno activo* por persona. Si deseas otro servicio, primero cancela el actual:`,
        buttons
      )
    );
    return true;
  };

  if (input.interactiveId?.startsWith("CANCELAR_MI_TURNO_")) {
    const apptId = input.interactiveId.replace("CANCELAR_MI_TURNO_", "");
    const upd = await query<{ turn_number: number }>(
      `UPDATE appointments
       SET status = 'cancelled'
       WHERE id = $1 AND business_id = $2 AND customer_phone = $3 AND status = 'confirmed'
       RETURNING turn_number`,
      [apptId, business.id, input.fromPhone]
    );
    if ((upd.rowCount || 0) > 0) {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          `✅ Tu *Turno #${upd.rows[0].turn_number}* fue cancelado. Ya puedes agendar uno nuevo si lo deseas:`,
          [
            { id: "CAT_SERVICIOS", title: "📅 Agendar Turno" },
            { id: "VOLVER_INICIO", title: "Menú principal" },
          ]
        )
      );
    } else {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          "Ese turno ya no está pendiente de atención o ya fue actualizado.",
          [{ id: "VOLVER_INICIO", title: "Menú principal" }]
        )
      );
    }
    return { session, replies };
  }

  // ---- FLUJO DE SERVICIOS Y TURNOS ----
  if (input.interactiveId === "CAT_SERVICIOS" || wantsAppointmentByText) {
    if (business.enable_appointments === false) {
      await sendWelcome();
      return { session, replies };
    }
    if (business.same_day_only) {
      const { dateStr: todayBogota } = getBogotaNow();
      if (await checkExistingActiveTurn(todayBogota)) {
        return { session, replies };
      }
    }
    const srvRes = await query<ServiceRow>(
      "SELECT * FROM services WHERE business_id = $1 AND active = TRUE ORDER BY created_at ASC LIMIT 10",
      [business.id]
    );
    if (srvRes.rowCount === 0) {
      await emit(
        sendWhatsAppButtons(waConfig, input.fromPhone, "Por ahora no hay servicios disponibles.", [
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ])
      );
      return { session, replies };
    }
    await updateSession(session.id, { step: "SERVICIOS" });
    await emit(
      sendWhatsAppList(
        waConfig,
        input.fromPhone,
        "Elige el *servicio* que deseas agendar:",
        "Ver Servicios",
        "Servicios",
        srvRes.rows.map((s) => ({
          id: `SERV_${s.id}`,
          title: s.name,
          description: `${formatMoney(s.price, business.currency)} · ${s.duration_minutes} min · ${s.short_desc}`,
        }))
      )
    );
    return { session, replies };
  }

  if (input.interactiveId?.startsWith("SERV_")) {
    const serviceId = input.interactiveId.replace("SERV_", "");
    const srvRes = await query<ServiceRow>(
      "SELECT * FROM services WHERE id = $1 AND business_id = $2 AND active = TRUE",
      [serviceId, business.id]
    );
    if (srvRes.rowCount === 0) {
      await sendWelcome();
      return { session, replies };
    }
    const s = srvRes.rows[0];
    await updateSession(session.id, {
      step: "SERVICIO_DETALLE",
      capturedData: { serviceId: s.id, serviceName: s.name, servicePrice: s.price },
    });
    const pitch = `*${s.name}*\n💰 Precio: ${formatMoney(s.price, business.currency)}\n⏱️ Duración: ${s.duration_minutes} minutos\n\n${s.long_desc}`;
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        pitch,
        [
          { id: "AGENDAR_TURNO", title: business.same_day_only ? "📅 Tomar turno hoy" : "📅 Elegir fecha" },
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ],
        s.image_url || undefined
      )
    );
    return { session, replies };
  }

  const promptTurnNameOrConfirm = async (captured: Record<string, string>, waitSummary: string) => {
    const custRes = await query<CustomerRow>(
      "SELECT * FROM customers WHERE business_id = $1 AND phone = $2 LIMIT 1",
      [business.id, input.fromPhone]
    );
    const existingCust = custRes.rows[0];
    if (existingCust?.nombre) {
      const merged: Record<string, string> = {
        ...captured,
        nombre: existingCust.nombre,
        cedula: existingCust.cedula || "",
      };
      await updateSession(session.id, { step: "TURNO_CONFIRMAR", capturedData: merged });
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          `¡Hola de nuevo, *${existingCust.nombre}*! 👋\n${waitSummary}\n¿Confirmamos tu turno con este nombre?`,
          [
            { id: "USAR_MIS_DATOS_TURNO", title: "✅ Confirmar turno" },
            { id: "TURNO_CAMBIAR_NOMBRE", title: "✏️ Cambiar nombre" },
          ]
        )
      );
      return;
    }
    await updateSession(session.id, { step: "TURNO_NOMBRE", capturedData: captured });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `Perfecto (${waitSummary}).\nEscribe tu *nombre completo* para confirmar tu turno:`
      )
    );
  };

  const handleDateSelection = async (dateStr: string) => {
    if (await checkExistingActiveTurn(dateStr)) {
      return;
    }
    const isQueueMode = (business.appointment_mode || "queue") === "queue";

    if (isQueueMode) {
      const queue = await getQueueForDate(business.id, business, dateStr);
      const captured: Record<string, string> = {
        ...(session.captured_data || {}),
        date: dateStr,
        time: queue.nextEstimatedTime,
        aheadCount: String(queue.waiting.length + (queue.current ? 1 : 0)),
        waitMin: String(queue.nextWaitMin),
      };
      const waitMsg = `Turno en fila para *${dateStr}* (${queue.waiting.length + (queue.current ? 1 : 0)} delante · espera aprox. *~${queue.nextWaitMin} min* / ${queue.nextEstimatedTime})`;
      await promptTurnNameOrConfirm(captured, waitMsg);
      return;
    }

    const slots = await getAvailableTimeSlots(business.id, business, dateStr);
    if (slots.length === 0) {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          business.same_day_only
            ? `Lo siento, ya no quedan horarios disponibles para hoy (*${dateStr}*) dentro de nuestro horario de atención.`
            : `Lo siento, ya no quedan horarios disponibles para el *${dateStr}*. Elige otro día:`,
          business.same_day_only
            ? [
                { id: "VER_FILA_TURNOS", title: "📊 Turno actual" },
                { id: "VOLVER_INICIO", title: "Menú principal" },
              ]
            : [
                { id: "AGENDAR_TURNO", title: "📅 Elegir otro día" },
                { id: "VOLVER_INICIO", title: "Menú principal" },
              ]
        )
      );
      return;
    }
    const captured = { ...(session.captured_data || {}), date: dateStr };
    await updateSession(session.id, { step: "TURNO_HORA", capturedData: captured });
    await emit(
      sendWhatsAppList(
        waConfig,
        input.fromPhone,
        `Horarios disponibles para el *${dateStr}*:`,
        "Elegir Hora",
        "Horarios",
        slots.map((t) => ({ id: `HORA_${t}`, title: t, description: "Disponible" }))
      )
    );
  };

  if (input.interactiveId === "AGENDAR_TURNO") {
    const days = getNextWorkDaysForBusiness(business, 7);
    if (days.length === 0) {
      const startH = business.work_start_hour ?? 9;
      const endH = business.work_end_hour ?? 18;
      const { dateStr: todayBogota, dow } = getBogotaNow();
      const allowed = new Set(
        (business.work_days || "1,2,3,4,5,6")
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => !Number.isNaN(n))
      );
      const closedSet = parseClosedDates(business.closed_dates);

      let closedText = "No hay días de atención abiertos en este momento.";
      if (business.same_day_only) {
        if (business.shop_status === "closed") {
          closedText = `🔴 El punto está marcado como *Cerrado hoy* (${todayBogota}). Vuelve cuando estemos abiertos.`;
        } else if (closedSet.has(todayBogota)) {
          closedText = `🔴 Hoy (*${todayBogota}*) está configurado como día cerrado / no laborable.`;
        } else if (!allowed.has(dow)) {
          closedText = `📅 Hoy no corresponde a un día laboral configurado para atención.`;
        } else {
          closedText = `⏰ Hoy ya cerró el horario para tomar turnos (atención: *${startH}:00 a ${endH}:00*). Solo se habilitan turnos dentro del mismo día.`;
        }
      }
      await emit(
        sendWhatsAppButtons(waConfig, input.fromPhone, closedText, [
          { id: "VER_FILA_TURNOS", title: "📊 Turno actual" },
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ])
      );
      return { session, replies };
    }

    if (business.same_day_only && days.length === 1) {
      await handleDateSelection(days[0].dateStr);
      return { session, replies };
    }

    const statusInfo = getEffectiveShopStatus(business);
    const isQueueMode = (business.appointment_mode || "queue") === "queue";
    const { dateStr: todayBogota } = getBogotaNow();
    const todayQueue = isQueueMode ? await getQueueForDate(business.id, business, todayBogota) : null;

    let promptHeader = isQueueMode
      ? "Selecciona el *día* para tomar tu turno por orden de llegada:"
      : "Selecciona el *día* en que deseas tu cita:";
    if (statusInfo.status === "closed") {
      promptHeader = `🔴 Hoy estamos cerrados, pero puedes separar turno para los próximos días:\n${promptHeader}`;
    } else if (statusInfo.status === "lunch") {
      promptHeader = `🍽️ Estamos en almuerzo (${business.lunch_start || "12:30"}-${business.lunch_end || "13:30"}), puedes tomar turno en fila de una vez.\n${promptHeader}`;
    } else if (statusInfo.status === "paused") {
      promptHeader = `⏸️ Atención pausada momentáneamente, igual puedes reservar tu puesto.\n${promptHeader}`;
    }

    await updateSession(session.id, { step: "TURNO_FECHA" });
    await emit(
      sendWhatsAppList(
        waConfig,
        input.fromPhone,
        promptHeader,
        "Elegir Día",
        "Días disponibles",
        days.map((d) => ({
          id: `FECHA_${d.dateStr}`,
          title: d.label,
          description:
            d.isToday && todayQueue
              ? `Orden llegada · ${todayQueue.waiting.length} en espera (~${todayQueue.nextWaitMin} min)`
              : d.dateStr,
        }))
      )
    );
    return { session, replies };
  }

  if (input.interactiveId?.startsWith("FECHA_")) {
    const dateStr = input.interactiveId.replace("FECHA_", "");
    await handleDateSelection(dateStr);
    return { session, replies };
  }

  if (input.interactiveId?.startsWith("HORA_")) {
    const timeStr = input.interactiveId.replace("HORA_", "");
    const captured: Record<string, string> = { ...(session.captured_data || {}), time: timeStr };
    await promptTurnNameOrConfirm(captured, `cita el *${captured.date}* a las *${timeStr}*`);
    return { session, replies };
  }

  if (input.interactiveId === "TURNO_CAMBIAR_NOMBRE") {
    await updateSession(session.id, { step: "TURNO_NOMBRE" });
    await emit(
      sendWhatsAppText(waConfig, input.fromPhone, "Escribe el *nombre completo* para tu turno:")
    );
    return { session, replies };
  }

  const askForBill = input.interactiveId?.startsWith("COMANDA_CUENTA_") && savedOptions.some(({ id }) => id === input.interactiveId)
    ? input.interactiveId.slice("COMANDA_CUENTA_".length) : "";
  if (tableIdPattern.test(askForBill)) {
    const { rows: [bill] } = await query<{ paid_at: Date | null; status: string }>(
      `SELECT o.paid_at, o.status FROM orders o WHERE o.id = $1 AND o.business_id = $2 AND o.is_table_bill
       AND EXISTS (SELECT 1 FROM table_bill_rounds r WHERE r.order_id = o.id AND r.session_id = $3)`,
      [askForBill, business.id, session.id],
    );
    if (!bill || bill.paid_at || bill.status === "cancelled") {
      await emit(sendWhatsAppButtons(waConfig, session.phone, "La comanda ya está cerrada.", [{ id: "CAT_FISICO", title: "Ver menú" }]));
      return { session, replies };
    }
    const notice = await markTableBillRequested(business.id, askForBill);
    if (notice && !notice.demo_profile) after(async () => {
      await notifyOrderCreated(business.id, askForBill, notice.table_name, "request").catch(() => undefined);
    });
    await emit(sendWhatsAppButtons(waConfig, session.phone, "El negocio recibió tu solicitud de cuenta.", [{ id: "CAT_FISICO", title: "Agregar productos" }]));
    return { session, replies };
  }

  const paymentChoice = /^PAGO_(cash|transfer|wompi)_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:_(nequi|bancolombia|davivienda))?$/.exec(input.interactiveId ?? "");
  if (paymentChoice && savedOptions.some(({ id }) => id === input.interactiveId)) {
    const method = paymentChoice[1] as PaymentMethod;
    const id = paymentChoice[2];
    const provider = (paymentChoice[3] ?? null) as TransferProvider | null;
    const { rows: [order] } = await query<{
      type: "fisico" | "digital"; total: string; payment_method: PaymentMethod | null; fulfillment_mode: OrderFulfillment | null;
    }>(
      `SELECT type, total, payment_method, fulfillment_mode FROM orders
       WHERE id = $1 AND business_id = $2 AND session_id = $3 AND status = 'pending' AND paid_at IS NULL AND NOT is_table_bill`,
      [id, business.id, session.id]
    );
    const checkoutUrl = order && method === "wompi" ? orderWompiCheckoutUrl(business, id, Number(order.total)) : null;
    const account = provider ? business.transfer_accounts?.[provider] : undefined;
    const available = order && (provider ? method === "transfer" && Boolean(account) : method === "transfer" ||
      (method === "cash" && order.type === "fisico" && business.cash_on_delivery_enabled !== false) ||
      Boolean(checkoutUrl));
    if (!available) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "Esa opción de pago ya no está disponible para este pedido."), false);
      return { session, replies };
    }
    const shortId = id.slice(0, 8).toUpperCase();
    const amount = formatMoney(order.total, business.currency);
    if (method === "transfer" && !provider && order.payment_method === null) {
      const providers = transferProviders.filter((option) => business.transfer_accounts?.[option]);
      if (providers.length) {
        await emit(sendWhatsAppButtons(waConfig, input.fromPhone,
          `🏦 *Transferencia · Pedido #${shortId}*\nTotal: *${amount}*\n\n¿A qué cuenta quieres transferir?`,
          providers.map((option) => ({
            id: `PAGO_transfer_${id}_${option}`,
            title: transferProviderLabels[option],
          }))
        ));
        return { session, replies };
      }
    }
    const selected = await query(
      `UPDATE orders SET payment_method = $4, payment_ref = $5, transfer_provider = $6
       WHERE id = $1 AND business_id = $2 AND session_id = $3 AND status = 'pending' AND paid_at IS NULL AND NOT is_table_bill
         AND (payment_method IS NULL OR (payment_method = $4 AND transfer_provider IS NOT DISTINCT FROM $6))`,
      [id, business.id, session.id, method, checkoutUrl ? `ORD_${id}` : null, provider]
    );
    if (!selected.rowCount) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "El pedido ya tiene un método de pago o cambió de estado."), false);
      return { session, replies };
    }
    if (checkoutUrl) {
      await emit(sendWhatsAppCtaUrl(
        waConfig, input.fromPhone,
        `💳 *Pedido #${shortId}* · ${amount}\nAbre Wompi y selecciona el pago con tarjeta. La confirmación llegará a este chat.`,
        "Pagar con Wompi", checkoutUrl
      ));
    } else if (method === "cash") {
      const dineIn = order.fulfillment_mode === "dine_in";
      const cashMessage = order.fulfillment_mode === "pickup" ? "Elegiste pagar en efectivo al recoger tu pedido."
        : dineIn
        ? "Elegiste pagar en efectivo en el local."
        : "Elegiste pagar en efectivo al recibir tu pedido.";
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone,
        `💵 *Pedido #${shortId}* · ${amount}\n${cashMessage}`,
        [{ id: "VER_MI_PEDIDO", title: "📍 Ver mi pedido" }, { id: "VOLVER_INICIO", title: "Menú principal" }]
      ));
      if (business.alert_phone && !waConfig.dryRun) {
        await sendWhatsAppText(waConfig, business.alert_phone,
          `💵 Pedido #${shortId} · ${amount}\nPago: ${paymentMethodLabel("cash", null, order.fulfillment_mode)}.`
        );
      }
    } else {
      const instructions = business.payment_instructions.trim();
      const fallback = instructions && instructions !== "Realiza tu pago por transferencia o link y espera la confirmación automática."
        ? instructions
        : "Solicita al negocio los datos para hacer la transferencia.";
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone,
        `🏦 *${paymentMethodLabel(method, provider)} · Pedido #${shortId}*\nTotal: *${amount}*\n\n${account ?? fallback}\n\nCuando realices el pago, envía tu comprobante por este chat.`,
        [{ id: `ENVIAR_COMPROBANTE_${id}`, title: "📸 Enviar comprobante" }, { id: "VOLVER_INICIO", title: "Menú principal" }]
      ));
    }
    return { session, replies };
  }

  const receiptAction = /^ENVIAR_COMPROBANTE(?:_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))?$/.exec(input.interactiveId ?? "");
  if (receiptAction) {
    const ordRes = await query<{ id: string; total: string; product_name: string; items: OrderItem[] }>(
      `SELECT o.id, o.total, o.items, p.name AS product_name
       FROM orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.business_id = $1 AND o.session_id = $2 AND o.status = 'pending' AND o.paid_at IS NULL
         AND CASE WHEN $3::uuid IS NULL THEN o.payment_method IS NULL
                  ELSE o.id = $3 AND o.payment_method = 'transfer' END
       ORDER BY o.created_at DESC, o.id DESC LIMIT 1`,
      [business.id, session.id, receiptAction[1] ?? null]
    );
    const pendingOrd = ordRes.rows[0];
    if (!pendingOrd) {
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "No hay un pedido pendiente que pueda recibir este comprobante."), false);
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "ESPERANDO_COMPROBANTE",
      botPaused: true,
      capturedData: { ...session.captured_data, _receiptOrderId: pendingOrd.id },
    });
    const msg = `📸 *Envío de comprobante · Pedido #${pendingOrd.id.slice(0, 8).toUpperCase()}*\nProductos: ${orderProductNames(pendingOrd.items, pendingOrd.product_name)}\nTotal: *${formatMoney(pendingOrd.total, business.currency)}*\n\nEnvíanos por aquí la *foto o captura de tu pago* (o el número de aprobación/referencia).\nEn cuanto lo validemos en nuestro panel recibirás tu confirmación automática.\n_(Escribe *menu* para volver al menú principal)_`;
    await emit(sendWhatsAppText(waConfig, input.fromPhone, msg));
    if (business.alert_phone && !waConfig.dryRun && pendingOrd) {
      await sendWhatsAppText(
        waConfig,
        business.alert_phone,
        `🧾 El cliente *${input.contactName || input.fromPhone}* va a enviar comprobante del *Pedido #${pendingOrd.id.slice(0, 8).toUpperCase()}* (${formatMoney(pendingOrd.total, business.currency)}).`
      );
    }
    return { session, replies };
  }

  // 2. Carta agrupada en la tienda web. WhatsApp conserva sus listas nativas.
  const categoryAction = input.storefront ? readStorefrontCategoryAction(input.interactiveId) : null;
  if (input.storefront && (input.interactiveId === "CAT_FISICO" || categoryAction)) {
    if (business.enable_physical === false) {
      await sendWelcome();
      return { session, replies };
    }

    const { rows: products } = await query<Pick<ProductRow, "id" | "name" | "price" | "short_desc" | "image_url"> & { menu_category: string | null }>(
      `SELECT id, name, price, short_desc, image_url, menu_category FROM products
       WHERE business_id = $1 AND active AND type = 'fisico' AND (NOT track_stock OR stock > 0)
       ORDER BY created_at, id`, [business.id],
    );
    const grouped = groupStorefrontProducts(products);
    const categories = [...grouped.values()].map(group => group.category);
    const selected = categoryAction ? grouped.get(categoryAction.key) : undefined;
    const catalog = { categories, selectedKey: selected?.category.key ?? null };
    const cart = { id: "CARRITO_VER", title: "Ver carrito" };
    await updateSession(session.id, { step: "CATALOGO", selectedProductId: null });

    if (!selected) {
      const text = categories.length === 0 ? "Por ahora no hay productos físicos disponibles."
        : categoryAction ? "Esa categoría ya no tiene productos disponibles. Elige otra categoría." : "*Carta de la tienda*\nElige una categoría para ver sus productos.";
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone, text, categories.length === 0
        ? [{ id: "VOLVER_INICIO", title: "Volver al menú" }]
        : session.cart_items.length ? [cart] : []), true, catalog);
      return { session, replies };
    }

    const pageSize = 7;
    const pages = Math.ceil(selected.products.length / pageSize);
    const page = Math.min(categoryAction?.page ?? 0, pages - 1);
    const { key, name } = selected.category;
    const rows = selected.products.slice(page * pageSize, (page + 1) * pageSize).map(product => ({
      id: `PROD_${product.id}`,
      title: product.name,
      description: `${formatMoney(product.price, business.currency)} · ${product.short_desc}`,
    }));
    if (page > 0) rows.push({ id: storefrontCategoryAction(key, page - 1), title: "Anterior", description: "Ver la página anterior" });
    if (page + 1 < pages) rows.push({ id: storefrontCategoryAction(key, page + 1), title: "Siguiente", description: "Ver más productos de esta categoría" });
    if (session.cart_items.length) rows.push({ ...cart, description: "Revisar productos y subtotal" });

    const heading = pages > 1 ? `${name} · Página ${page + 1} de ${pages}` : name;
    await emit(sendWhatsAppList(waConfig, input.fromPhone, `*${heading}*`, "Ver productos", name, rows), true, catalog);
    return { session, replies };
  }

  // Listas de WhatsApp y sesiones web iniciadas con la paginación anterior.
  const physicalCatalog = /^CAT_FISICO(?:_P_(\d{1,6}))?$/.exec(input.interactiveId ?? "");
  if (input.interactiveId === "CAT_DIGITAL" || physicalCatalog) {
    const typeFilter = input.interactiveId === "CAT_DIGITAL" ? "digital" : "fisico";
    if (
      (typeFilter === "digital" && business.enable_digital === false) ||
      (typeFilter === "fisico" && business.enable_physical === false)
    ) {
      await sendWelcome();
      return { session, replies };
    }
    const page = Number(physicalCatalog?.[1] ?? 0);
    const pageSize = physicalCatalog ? 7 : 10;
    const prodRes = await query<ProductRow>(
      `SELECT * FROM products
       WHERE business_id = $1 AND active = TRUE AND type = $2
         AND (type = 'fisico' AND (NOT track_stock OR stock > 0) OR type = 'digital' AND
           (delivery_asset_id IS NOT NULL OR NULLIF(BTRIM(delivery_url), '') IS NOT NULL OR NULLIF(BTRIM(delivery_license), '') IS NOT NULL))
       ORDER BY created_at, id
       LIMIT $3 OFFSET $4`,
      [business.id, typeFilter, physicalCatalog ? pageSize + 1 : pageSize, page * pageSize]
    );

    if (prodRes.rowCount === 0) {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          `Por ahora no hay productos ${typeFilter === "digital" ? "digitales" : "físicos"} disponibles.`,
          page > 0
            ? [{ id: "CAT_FISICO", title: "Inicio del catálogo" }, { id: "CARRITO_VER", title: "Ver carrito" }]
            : [{ id: "VOLVER_INICIO", title: "Volver al menú" }]
        )
      );
      return { session, replies };
    }

    await updateSession(session.id, { step: "CATALOGO" });
    const label = typeFilter === "digital" ? "Digitales" : "Físicos";
    const rows = prodRes.rows.slice(0, pageSize).map((p) => ({
      id: `PROD_${p.id}`,
      title: p.name,
      description: `${formatMoney(p.price, business.currency)} · ${p.short_desc}`,
    }));
    if (physicalCatalog) {
      if (page > 0) rows.push({ id: `CAT_FISICO_P_${page - 1}`, title: "Anterior", description: "Ver la página anterior" });
      if (prodRes.rows.length > pageSize) rows.push({ id: `CAT_FISICO_P_${page + 1}`, title: "Siguiente", description: "Ver más productos" });
      if (session.cart_items.length) rows.push({ id: "CARRITO_VER", title: "Ver carrito", description: "Revisar productos y subtotal" });
    }
    await emit(
      sendWhatsAppList(
        waConfig,
        input.fromPhone,
        physicalCatalog && input.storefront
          ? `*Carta de la tienda · Página ${page + 1}*\nSelecciona un producto para ver su precio y disponibilidad.`
          : `Estos son nuestros productos *${label}* disponibles. Selecciona uno para ver detalles y comprar:`,
        `Ver ${label}`,
        label,
        rows
      )
    );
    return { session, replies };
  }

  // 3. Producto seleccionado desde Lista
  if (input.interactiveId?.startsWith("PROD_")) {
    const productId = input.interactiveId.replace("PROD_", "");
    const prodRes = await query<ProductRow>(
      "SELECT * FROM products WHERE id = $1 AND business_id = $2 AND active = TRUE",
      [productId, business.id]
    );
    if (prodRes.rowCount === 0) {
      await sendWelcome();
      return { session, replies };
    }

    const p = prodRes.rows[0];
    const delivery = p.type === "digital" ? productDigitalDelivery(p) : null;
    if (p.type === "digital" && !delivery) {
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone, "Este producto todavía no tiene una entrega configurada.", [
        { id: "CAT_DIGITAL", title: "Ver catálogo" },
      ]));
      return { session, replies };
    }
    await updateSession(session.id, { step: "DETALLE", selectedProductId: p.id });

    const outOfStock = p.type === "fisico" && orderableQuantity(p) <= 0;
    const availability = p.track_stock ? `En stock: ${p.stock}` : "Por preparación";
    const shipping = business.shipping_mode === "fixed"
      ? `Envío: ${formatMoney(business.shipping_cost, business.currency)}`
      : business.shipping_mode === "zones" ? "Domicilio según zona" : "Domicilio según recorrido";
    const extra = delivery ? `⚡ Entrega tras confirmar el pago · ${digitalDeliveryKinds[delivery.kind]}`
      : outOfStock ? "Agotado por ahora." : `📦 ${availability} | ${shipping}`;

    const pitch = `*${p.name}*\n💰 Precio: ${formatMoney(p.price, business.currency)}\n${extra}\n\n${p.long_desc}`;
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        pitch,
        p.type === "fisico" ? [
          ...(outOfStock ? [] : [
            { id: `CARRITO_SUMAR_${p.id}`, title: "Agregar al carrito" },
            { id: `CARRITO_CANTIDAD_${p.id}`, title: "Elegir cantidad" },
          ]),
          { id: "CAT_FISICO", title: "Volver al catálogo" },
        ] : [
          { id: "COMPRAR_AHORA", title: "Comprar ahora" },
          { id: "VER_FAQ", title: "Dudas frecuentes" },
          { id: "VOLVER_INICIO", title: "Menú principal" },
        ],
        p.image_url || undefined
      )
    );
    return { session, replies };
  }

  // 4. Preguntas frecuentes
  if (input.interactiveId === "VER_FAQ_INICIO") {
    await emit(
      sendWhatsAppButtons(waConfig, input.fromPhone, business.faq_text, [
        { id: "VOLVER_INICIO", title: "Menú principal" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ])
    );
    return { session, replies };
  }

  if (input.interactiveId === "VER_FAQ") {
    await emit(
      sendWhatsAppButtons(waConfig, input.fromPhone, business.faq_text, [
        { id: "COMPRAR_AHORA", title: "Comprar ahora" },
        { id: "VOLVER_INICIO", title: "Menú principal" },
      ])
    );
    return { session, replies };
  }

  // 5. Iniciar Checkout (con reconocimiento por celular o cédula)
  const checkoutFromCart = input.interactiveId === "CARRITO_CONFIRMAR";
  const checkoutCart = checkoutFromCart ? await loadCartLines(business.id, session.cart_items) : [];
  const cartUnavailable = checkoutCart.some((line) => line.unavailable);
  if (checkoutFromCart && (session.step !== "CARRITO" || !checkoutCart.length ||
    cartUnavailable || business.enable_physical === false)) {
    if (session.step.startsWith("CHECKOUT_") || session.step.startsWith("BUSCAR_")) return { session, replies };
    await showCart(cartUnavailable ? "Hay productos sin suficientes unidades. Ajusta el carrito para continuar." : undefined);
    return { session, replies };
  }
  const selectedId = checkoutFromCart ? checkoutCart[0].productId : session.selected_product_id;
  const prodRes = selectedId
    ? await query<ProductRow>("SELECT * FROM products WHERE id = $1 AND business_id = $2", [
        selectedId,
        business.id,
      ])
    : null;
  const selectedProduct = prodRes?.rows[0];
  const ownOpenBill = async (orderId: string | null = null) => (await query<{ id: string; table_id: string; table_name: string; ordered_by: string | null }>(
    `SELECT o.id, t.id AS table_id, t.name AS table_name, r.ordered_by
     FROM table_bill_rounds r JOIN orders o ON o.id = r.order_id JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     WHERE r.session_id = $1 AND o.business_id = $2 AND ($3::uuid IS NULL OR o.id = $3)
       AND r.status <> 'cancelled' AND o.is_table_bill AND o.paid_at IS NULL AND o.status <> 'cancelled' AND t.active
     ORDER BY r.created_at DESC, r.id DESC LIMIT 1`, [session.id, business.id, orderId],
  )).rows[0];
  if (orderReview && selectedProduct && input.interactiveId === reviewAction(orderReview.id, "ENVIAR")) {
    await reviewOrCreateOrder(
      business, session, selectedProduct, session.captured_data, waConfig, emit, orderReview.fulfillmentMode,
      { id: orderReview.id, publicDemo: input.publicDemo, observations: input.observations },
    );
    return { session, replies };
  }
  if (orderReview && input.interactiveId === reviewAction(orderReview.id, "VOLVER")) {
    const back = await query(
      `UPDATE sessions SET step = $2, captured_data = captured_data - '_order_review', last_interaction = NOW()
       WHERE id = $1 AND step = $3 AND captured_data->>'_order_review' = $4`,
      [session.id, selectedProduct?.type === "fisico" ? "CARRITO" : "INICIO", orderReviewStep, session.captured_data._order_review]
    );
    if (back.rowCount) {
      if (selectedProduct?.type === "fisico") await showCart();
      else await sendWelcome();
    }
    return { session, replies };
  }

  if (checkoutFromCart && selectedProduct) {
    const moved = await query(
      `UPDATE sessions SET step = 'CHECKOUT_ENTREGA', selected_product_id = $2,
               captured_data = '{}'::jsonb, last_interaction = NOW()
       WHERE id = $1 AND step = 'CARRITO'`,
      [session.id, selectedProduct.id]
    );
    if (moved.rowCount) {
      const bill = await ownOpenBill();
      await emit(bill ? sendWhatsAppButtons(waConfig, input.fromPhone, `Tu comanda sigue abierta en *${bill.table_name}*.`, [
        { id: `CHECKOUT_TANDA_${bill.id}`, title: "Sumar a mi mesa" },
        { id: "CHECKOUT_OTRA_MODALIDAD", title: "Cambiar modalidad" },
      ]) : sendWhatsAppButtons(waConfig, input.fromPhone, "¿Cómo quieres recibir tu pedido?", fulfillmentButtons));
    }
    return { session, replies };
  }

  if (session.step === "CHECKOUT_ENTREGA" && selectedProduct?.type === "fisico" && savedOptions.some(({ id }) => id === input.interactiveId)) {
    const roundTarget = input.interactiveId?.startsWith("CHECKOUT_TANDA_") ? input.interactiveId.slice("CHECKOUT_TANDA_".length) : "";
    if (tableIdPattern.test(roundTarget)) {
      const bill = await ownOpenBill(roundTarget);
      if (bill) {
        await reviewOrCreateOrder(business, session, selectedProduct, {
          nombre: bill.ordered_by || session.contact_name || "Cliente en mesa",
          mesa: bill.table_name, _checkout_table_id: bill.table_id, _checkout_bill_id: bill.id,
        }, waConfig, emit, "dine_in");
      } else await emit(sendWhatsAppButtons(waConfig, input.fromPhone, "La comanda ya no está abierta. ¿Cómo quieres recibir tu pedido?", fulfillmentButtons));
      return { session, replies };
    }
    if (input.interactiveId === "CHECKOUT_OTRA_MODALIDAD") {
      await emit(sendWhatsAppButtons(waConfig, input.fromPhone, "¿Cómo quieres recibir tu pedido?", fulfillmentButtons));
      return { session, replies };
    }
  }

  if (input.interactiveId === "CHECKOUT_COMER_LOCAL" && session.step === "CHECKOUT_ENTREGA" && selectedProduct?.type === "fisico") {
    const moved = await query(
      "UPDATE sessions SET step = $2, last_interaction = NOW() WHERE id = $1 AND step = 'CHECKOUT_ENTREGA'",
      [session.id, checkoutTableStep],
    );
    if (moved.rowCount) await emit(sendCheckoutTables(business.id, waConfig, input.fromPhone));
    return { session, replies };
  }

  const pickupChoice = input.interactiveId === "CHECKOUT_LOCAL";
  const deliveryChoice = input.interactiveId === "CHECKOUT_DOMICILIO";
  if (pickupChoice && session.step === "CHECKOUT_ENTREGA" && selectedProduct?.type === "fisico") {
    const moved = await query(
      `UPDATE sessions SET step = 'CHECKOUT_NOMBRE_RECOGIDA', last_interaction = NOW()
       WHERE id = $1 AND step = 'CHECKOUT_ENTREGA'`,
      [session.id]
    );
    if (moved.rowCount) await emit(sendWhatsAppText(waConfig, input.fromPhone, "¿A qué nombre dejamos el pedido para recoger?"));
    return { session, replies };
  }
  if (deliveryChoice && session.step === "CHECKOUT_ENTREGA" && selectedProduct?.type === "fisico") {
    const moved = await query(
      `UPDATE sessions SET step = 'CHECKOUT_INICIAR_DOMICILIO', last_interaction = NOW()
       WHERE id = $1 AND step = 'CHECKOUT_ENTREGA'`,
      [session.id]
    );
    if (!moved.rowCount) return { session, replies };
  }

  const promptSavedCustomer = async (cust: CustomerRow) => {
    if (!selectedProduct) {
      await sendWelcome();
      return;
    }
    const merged: Record<string, string> = {
      contactPhone: cust.phone || "",
      cedula: cust.cedula || "",
      nombre: cust.nombre || "",
      correo: cust.correo || "",
      ciudad: cust.ciudad || "",
      direccion: cust.direccion || "",
      customer_lat: cust.lat != null ? String(cust.lat) : "",
      customer_lng: cust.lng != null ? String(cust.lng) : "",
    };
    await updateSession(session.id, { step: "CHECKOUT_CONFIRMAR_CLIENTE", capturedData: merged });

    const infoLine =
      selectedProduct.type === "digital"
        ? `📧 Correo: ${cust.correo || "Sin correo"}`
        : `📍 Envío: ${cust.ciudad || ""} · ${cust.direccion || "Sin dirección"}`;
    const cedulaLine = cust.cedula
      ? `\n🪪 Cédula: ${cust.cedula}`
      : `\n⚠️ *Sin cédula registrada todavía*`;

    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        `¡Hola de nuevo, *${cust.nombre}*! 👋 Tengo guardados tus datos:${cedulaLine}\n${infoLine}\n\n¿Usamos estos mismos datos?`,
        cust.cedula
          ? [
              { id: "USAR_MIS_DATOS", title: "✅ Usar estos datos" },
              {
                id: selectedProduct.type === "digital" ? "CAMBIAR_CORREO" : "CAMBIAR_DIRECCION",
                title: selectedProduct.type === "digital" ? "✏️ Cambiar correo" : "✏️ Otra dirección",
              },
              { id: "RECARGAR_DATOS", title: "🔄 Editar todo" },
            ]
          : [
              { id: "USAR_MIS_DATOS", title: "✅ Usar estos datos" },
              {
                id: selectedProduct.type === "digital" ? "CAMBIAR_CORREO" : "CAMBIAR_DIRECCION",
                title: selectedProduct.type === "digital" ? "✏️ Cambiar correo" : "✏️ Otra dirección",
              },
              { id: "AGREGAR_CEDULA", title: "🪪 Registrar cédula" },
            ]
      )
    );
  };

  if (input.interactiveId === "COMPRAR_AHORA" ||
      (deliveryChoice && ["CHECKOUT_ENTREGA", "CHECKOUT_INICIAR_DOMICILIO"].includes(session.step) && selectedProduct?.type === "fisico")) {
    if (!selectedProduct || (selectedProduct.type === "digital" && (!selectedProduct.active || business.enable_digital === false))) {
      await sendWelcome();
      return { session, replies };
    }
    if (!deliveryChoice && selectedProduct.type === "fisico") {
      const notice = session.step === "DETALLE"
        ? await changeCart(business.id, session.id, selectedProduct.id, 1, input.waMessageId)
        : undefined;
      await showCart(notice);
      return { session, replies };
    }
    const custRes = await query<CustomerRow>(
      "SELECT * FROM customers WHERE business_id = $1 AND phone = $2 LIMIT 1",
      [business.id, input.fromPhone]
    );
    const cust = custRes.rows[0];
    const hasEnough =
      cust?.nombre &&
      (selectedProduct.type === "digital" ? Boolean(cust.correo) : Boolean(cust.direccion));

    if (hasEnough && cust) {
      await promptSavedCustomer(cust);
      return { session, replies };
    }

    if (input.storefront) {
      if (cust?.nombre && selectedProduct.type === "fisico") {
        await updateSession(session.id, {
          step: "CHECKOUT_CIUDAD",
          capturedData: { nombre: cust.nombre, correo: cust.correo ?? "" },
        });
        await emit(sendWhatsAppText(waConfig, input.fromPhone, `Gracias, ${cust.nombre}. ¿En qué *ciudad* recibes el envío?`));
        return { session, replies };
      }
      await updateSession(session.id, { step: "CHECKOUT_NOMBRE", capturedData: {} });
      await emit(sendWhatsAppText(waConfig, input.fromPhone, "¿A nombre de quién va el pedido?"));
      return { session, replies };
    }

    await updateSession(session.id, { step: "CHECKOUT_TIPO_CLIENTE", capturedData: {} });
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        "Para agilizar tu pedido, cuéntanos si ya has comprado antes con nosotros:",
        [
          { id: "CLIENTE_NUEVO", title: "🆕 Cliente nuevo" },
          { id: "CLIENTE_RECURRENTE", title: "🔎 Cédula o teléfono" },
        ]
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "CLIENTE_NUEVO" || input.interactiveId === "RECARGAR_DATOS") {
    await updateSession(session.id, { step: "CHECKOUT_METODO_REGISTRO", capturedData: {} });
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        "¿Cómo prefieres registrarte?\n\n1️⃣ Con tu *número de cédula*\n2️⃣ Solo con tu *número de celular*",
        [
          { id: "REGISTRAR_POR_CEDULA", title: "🪪 Con mi Cédula" },
          { id: "REGISTRAR_POR_CELULAR", title: "📱 Con mi Celular" },
        ]
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "REGISTRAR_POR_CEDULA") {
    await updateSession(session.id, { step: "CHECKOUT_CEDULA", capturedData: {} });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        "🪪 *Registro con Cédula*\nEscribe tu número de *cédula* (solo números, sin letras ni puntos):"
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "REGISTRAR_POR_CELULAR") {
    await updateSession(session.id, {
      step: "CHECKOUT_CELULAR",
      capturedData: { cedula: "" },
    });
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        "📱 *Registro con Celular*\nEscribe tu *número de celular* (ej. `3001234567`, solo números) o usa tu WhatsApp actual:",
        [{ id: "USAR_WHATSAPP_ACTUAL", title: "📱 Usar este WhatsApp" }]
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "USAR_WHATSAPP_ACTUAL") {
    await updateSession(session.id, {
      step: "CHECKOUT_NOMBRE",
      capturedData: { ...(session.captured_data || {}), contactPhone: input.fromPhone, cedula: "" },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `✅ Celular confirmado: *+${input.fromPhone}*.\nAhora escribe tu *nombre completo*:`
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "CLIENTE_RECURRENTE") {
    await updateSession(session.id, { step: "CHECKOUT_METODO_BUSCAR", capturedData: {} });
    await emit(
      sendWhatsAppButtons(
        waConfig,
        input.fromPhone,
        "¿Con qué dato quieres buscar tu registro anterior?\n\n1️⃣ Con tu *Cédula*\n2️⃣ Con tu *Celular*",
        [
          { id: "BUSCAR_POR_CEDULA", title: "🪪 Buscar por Cédula" },
          { id: "BUSCAR_POR_CELULAR", title: "📱 Buscar por Celular" },
        ]
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "BUSCAR_POR_CEDULA") {
    await updateSession(session.id, { step: "BUSCAR_CEDULA", capturedData: {} });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        "🪪 Escribe tu número de *cédula* (solo números) para buscar tus datos:"
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "BUSCAR_POR_CELULAR") {
    await updateSession(session.id, { step: "BUSCAR_CELULAR", capturedData: {} });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        "📱 Escribe tu número de *celular* (ej. `3001234567`, solo números) para buscar tus datos:"
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "AGREGAR_CEDULA") {
    await updateSession(session.id, { step: "REGISTRAR_CEDULA_ACTUAL" });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        "Escribe tu número de *cédula* para guardarlo en tu perfil y poder consultarte luego:"
      )
    );
    return { session, replies };
  }

  if (input.interactiveId === "CAMBIAR_DIRECCION") {
    await updateSession(session.id, { step: "CHECKOUT_CIUDAD" });
    await emit(
      sendWhatsAppText(waConfig, input.fromPhone, "¿A qué *ciudad* enviamos este pedido?")
    );
    return { session, replies };
  }

  if (input.interactiveId === "CAMBIAR_CORREO") {
    await updateSession(session.id, { step: "CHECKOUT_CORREO" });
    await emit(
      sendWhatsAppText(waConfig, input.fromPhone, "Escribe el nuevo *correo electrónico*:")
    );
    return { session, replies };
  }

  if (input.interactiveId === "USAR_MIS_DATOS" && session.step === "CHECKOUT_CONFIRMAR_CLIENTE" && selectedProduct) {
    const captured = session.captured_data || {};
    const zones = parseShippingZones(business.shipping_zones);
    if (selectedProduct.type === "fisico" && business.shipping_mode === "zones" && zones.length > 0) {
      await updateSession(session.id, { step: "CHECKOUT_ZONA", capturedData: captured });
      await emit(
        sendWhatsAppList(
          waConfig,
          input.fromPhone,
          "Selecciona tu *zona o tipo de entrega* para calcular el domicilio:",
          "Elegir Zona",
          "Zonas de entrega",
          zones.slice(0, 10).map((z, idx) => ({
            id: `ZONA_${idx}`,
            title: z.label,
            description: z.cost === 0 ? "Gratis / Recoger" : formatMoney(z.cost, business.currency),
          }))
        )
      );
      return { session, replies };
    }
    await reviewOrCreateOrder(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  // 6. Captura de datos según paso del embudo
  const textValue = (input.textBody || "").trim();
  const parseNumericDocument = (raw: string, maxLen = 12): string | null => {
    const cleaned = raw.trim().replace(/[\s.,-]/g, "");
    if (!/^\d+$/.test(cleaned)) return null;
    if (cleaned.length < 5 || cleaned.length > maxLen) return null;
    return cleaned;
  };

  if (session.step === "BUSCAR_CEDULA" && textValue) {
    if (textValue.toLowerCase() === "omitir" || textValue.toLowerCase() === "celular") {
      await updateSession(session.id, {
        step: "CHECKOUT_CELULAR",
        capturedData: { cedula: "" },
      });
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          "📱 Escribe tu *número de celular* (solo números) o usa tu WhatsApp actual:",
          [{ id: "USAR_WHATSAPP_ACTUAL", title: "📱 Usar este WhatsApp" }]
        )
      );
      return { session, replies };
    }
    const cleanCed = parseNumericDocument(textValue, 12);
    if (!cleanCed) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "⚠️ Escribe tu *cédula* usando *solo números* (sin letras, entre 5 y 12 dígitos) o escribe *celular* para registrarte con celular:"
        )
      );
      return { session, replies };
    }
    const foundRes = await query<CustomerRow>(
      `SELECT * FROM customers
       WHERE business_id = $1 AND cedula = $2 AND ($3::text IS NULL OR phone = $3)
       LIMIT 1`,
      [business.id, cleanCed, input.storefront ? input.fromPhone : null]
    );
    if ((foundRes.rowCount || 0) > 0 && selectedProduct) {
      await promptSavedCustomer(foundRes.rows[0]);
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_CEDULA_CONFIRMAR",
      capturedData: { pendingCedula: cleanCed },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `No encontré la cédula *${cleanCed}* registrada todavía.\n\nPara registrarte con esa *CÉDULA*, *vuelve a escribirla* exactamente igual para confirmarla (o escribe *celular* / *corregir*):`
      )
    );
    return { session, replies };
  }

  if (session.step === "BUSCAR_CELULAR" && textValue) {
    const cleanPhone = parseNumericDocument(textValue, 15);
    if (!cleanPhone || cleanPhone.length < 7) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "⚠️ Escribe tu número de *celular* usando *solo números* (sin letras, entre 7 y 15 dígitos):"
        )
      );
      return { session, replies };
    }
    const withPrefix =
      cleanPhone.length === 10 && cleanPhone.startsWith("3") ? `57${cleanPhone}` : cleanPhone;
    const foundRes = await query<CustomerRow>(
      `SELECT * FROM customers
       WHERE business_id = $1 AND (phone = $2 OR phone = $3) AND ($4::text IS NULL OR phone = $4)
       LIMIT 1`,
      [business.id, cleanPhone, withPrefix, input.storefront ? input.fromPhone : null]
    );
    if ((foundRes.rowCount || 0) > 0 && selectedProduct) {
      await promptSavedCustomer(foundRes.rows[0]);
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_CELULAR_CONFIRMAR",
      capturedData: { pendingPhone: cleanPhone, cedula: "" },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `No encontré el celular *${cleanPhone}* registrado todavía.\n\nPara registrarte con ese *CELULAR*, *vuelve a escribirlo* exactamente igual para confirmarlo (o escribe *corregir*):`
      )
    );
    return { session, replies };
  }

  if (session.step === "REGISTRAR_CEDULA_ACTUAL" && textValue) {
    const cleanCedula = parseNumericDocument(textValue, 12);
    if (!cleanCedula) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "⚠️ La cédula debe contener *solo números* (sin letras, entre 5 y 12 dígitos). Escríbela nuevamente:"
        )
      );
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "REGISTRAR_CEDULA_CONFIRMAR",
      capturedData: { ...(session.captured_data || {}), pendingCedula: cleanCedula },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `🪪 Recibí: *${cleanCedula}*\nPor seguridad, *vuelve a escribir tu cédula* para confirmarla (o escribe *corregir*):`
      )
    );
    return { session, replies };
  }

  if (session.step === "REGISTRAR_CEDULA_CONFIRMAR" && textValue) {
    if (textValue.toLowerCase() === "corregir") {
      await updateSession(session.id, {
        step: "REGISTRAR_CEDULA_ACTUAL",
        capturedData: { ...(session.captured_data || {}), pendingCedula: "" },
      });
      await emit(
        sendWhatsAppText(waConfig, input.fromPhone, "✍️ Escribe nuevamente tu número de *cédula* (solo números):")
      );
      return { session, replies };
    }
    const pendingCedula = String((session.captured_data || {}).pendingCedula || "");
    const cedConfirm = parseNumericDocument(textValue, 12);
    if (!cedConfirm) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `⚠️ Escribe *solo números* para confirmar tu cédula (*${pendingCedula}*), o escribe *corregir*:`
        )
      );
      return { session, replies };
    }
    if (cedConfirm !== pendingCedula) {
      await updateSession(session.id, {
        step: "REGISTRAR_CEDULA_ACTUAL",
        capturedData: { ...(session.captured_data || {}), pendingCedula: "" },
      });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `❌ Las cédulas no coinciden (*${pendingCedula}* vs *${cedConfirm}*).\n✍️ Escribe tu *cédula* nuevamente (solo números):`
        )
      );
      return { session, replies };
    }
    await upsertCustomer(business.id, input.fromPhone, { cedula: cedConfirm });
    const updatedRes = await query<CustomerRow>(
      "SELECT * FROM customers WHERE business_id = $1 AND phone = $2 LIMIT 1",
      [business.id, input.fromPhone]
    );
    if (updatedRes.rows[0]) {
      await promptSavedCustomer(updatedRes.rows[0]);
      return { session, replies };
    }
  }

  if (session.step === "CHECKOUT_CEDULA" && textValue) {
    if (textValue.toLowerCase() === "omitir") {
      await updateSession(session.id, {
        step: "CHECKOUT_NOMBRE",
        capturedData: { ...(session.captured_data || {}), cedula: "", pendingCedula: "" },
      });
      await emit(
        sendWhatsAppText(waConfig, input.fromPhone, "Ahora escribe tu *nombre completo*:")
      );
      return { session, replies };
    }
    const ced = parseNumericDocument(textValue, 12);
    if (!ced) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "⚠️ La cédula debe tener *solo números* (sin letras, entre 5 y 12 dígitos).\nEscríbela nuevamente o escribe *omitir*:"
        )
      );
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_CEDULA_CONFIRMAR",
      capturedData: { ...(session.captured_data || {}), pendingCedula: ced },
    });
    const isLikelyMobile = /^3\d{9}$/.test(ced);
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        isLikelyMobile
          ? `🪪 Recibí *${ced}* en modo *Cédula*.\n*(Si ese número es tu celular y no tu cédula, escribe *celular*)*.\nSi sí es tu cédula, *vuelve a escribirla* para confirmar (o escribe *corregir*):`
          : `🪪 Recibí: *${ced}*\nPor seguridad, *vuelve a escribir tu número de cédula* exactamente igual para confirmarlo (o escribe *corregir* / *celular*):`
      )
    );
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CEDULA_CONFIRMAR" && textValue) {
    if (textValue.toLowerCase() === "celular" || textValue.toLowerCase() === "omitir") {
      const pending = String((session.captured_data || {}).pendingCedula || "");
      if (textValue.toLowerCase() === "celular" && pending.length >= 7) {
        await updateSession(session.id, {
          step: "CHECKOUT_NOMBRE",
          capturedData: {
            ...(session.captured_data || {}),
            contactPhone: pending,
            cedula: "",
            pendingCedula: "",
          },
        });
        await emit(
          sendWhatsAppText(
            waConfig,
            input.fromPhone,
            `✅ Celular confirmado: *${pending}*.\nAhora escribe tu *nombre completo*:`
          )
        );
        return { session, replies };
      }
      await updateSession(session.id, {
        step: "CHECKOUT_CELULAR",
        capturedData: { ...(session.captured_data || {}), cedula: "", pendingCedula: "" },
      });
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          "📱 Escribe tu *número de celular* (solo números) o usa tu WhatsApp actual:",
          [{ id: "USAR_WHATSAPP_ACTUAL", title: "📱 Usar este WhatsApp" }]
        )
      );
      return { session, replies };
    }
    if (textValue.toLowerCase() === "corregir") {
      await updateSession(session.id, {
        step: "CHECKOUT_CEDULA",
        capturedData: { ...(session.captured_data || {}), pendingCedula: "" },
      });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "✍️ Escribe nuevamente tu número de *cédula* (solo números) o *celular*:"
        )
      );
      return { session, replies };
    }
    const pendingCedula = String((session.captured_data || {}).pendingCedula || "");
    const cedConfirm = parseNumericDocument(textValue, 12);
    if (!cedConfirm) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `⚠️ Escribe *solo números* para confirmar tu cédula (*${pendingCedula}*), o escribe *corregir* / *celular*:`
        )
      );
      return { session, replies };
    }
    if (cedConfirm !== pendingCedula) {
      await updateSession(session.id, {
        step: "CHECKOUT_CEDULA",
        capturedData: { ...(session.captured_data || {}), pendingCedula: "" },
      });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `❌ Las dos cédulas no coinciden (*${pendingCedula}* vs *${cedConfirm}*).\n✍️ Escribe tu número de *cédula* nuevamente (solo números) o *celular*:`
        )
      );
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_NOMBRE",
      capturedData: { ...(session.captured_data || {}), cedula: cedConfirm, pendingCedula: "" },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `✅ Cédula confirmada: *${cedConfirm}*.\nAhora escribe tu *nombre completo*:`
      )
    );
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CELULAR" && textValue) {
    const cel = parseNumericDocument(textValue, 15);
    if (!cel || cel.length < 7) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "⚠️ El celular debe tener *solo números* (sin letras, entre 7 y 15 dígitos, ej. `3001234567`). Escríbelo nuevamente:"
        )
      );
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_CELULAR_CONFIRMAR",
      capturedData: { ...(session.captured_data || {}), pendingPhone: cel, cedula: "" },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `📱 Recibí el celular: *${cel}*\nPor seguridad, *vuelve a escribir tu número de celular* para confirmarlo (o escribe *corregir*):`
      )
    );
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CELULAR_CONFIRMAR" && textValue) {
    if (textValue.toLowerCase() === "corregir") {
      await updateSession(session.id, {
        step: "CHECKOUT_CELULAR",
        capturedData: { ...(session.captured_data || {}), pendingPhone: "", cedula: "" },
      });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          "✍️ Escribe nuevamente tu número de *celular* (solo números):"
        )
      );
      return { session, replies };
    }
    const pendingPhone = String((session.captured_data || {}).pendingPhone || "");
    const celConfirm = parseNumericDocument(textValue, 15);
    if (!celConfirm || celConfirm.length < 7) {
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `⚠️ Escribe *solo números* para confirmar tu celular (*${pendingPhone}*), o escribe *corregir*:`
        )
      );
      return { session, replies };
    }
    if (celConfirm !== pendingPhone) {
      await updateSession(session.id, {
        step: "CHECKOUT_CELULAR",
        capturedData: { ...(session.captured_data || {}), pendingPhone: "", cedula: "" },
      });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `❌ Los números de celular no coinciden (*${pendingPhone}* vs *${celConfirm}*).\n✍️ Escríbelo nuevamente (solo números):`
        )
      );
      return { session, replies };
    }
    await updateSession(session.id, {
      step: "CHECKOUT_NOMBRE",
      capturedData: {
        ...(session.captured_data || {}),
        contactPhone: celConfirm,
        pendingPhone: "",
        cedula: "",
      },
    });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        `✅ Celular confirmado: *${celConfirm}*.\nAhora escribe tu *nombre completo*:`
      )
    );
    return { session, replies };
  }

  if (session.step === checkoutTableStep && selectedProduct?.type === "fisico") {
    const action = savedOptions.find(({ id }) => id === input.interactiveId)?.id;
    if (action?.startsWith(tablePagePrefix)) {
      await emit(sendCheckoutTables(business.id, waConfig, input.fromPhone, Number(action.slice(tablePagePrefix.length))));
      return { session, replies };
    }

    const tableId = action?.startsWith(tableActionPrefix) ? action.slice(tableActionPrefix.length) : "";
    const table = tableIdPattern.test(tableId) ? (await query<{ name: string }>(
      "SELECT name FROM restaurant_tables WHERE id = $1 AND business_id = $2 AND active",
      [tableId, business.id],
    )).rows[0] : undefined;
    const withoutTable = action === withoutTableButton.id || (!input.interactiveId && !input.location && lower === "sin mesa");
    if (!table && !withoutTable) {
      const notice = tableId ? "Esa mesa ya no está disponible." : "Usa las opciones del chat para continuar.";
      await emit(sendCheckoutTables(business.id, waConfig, input.fromPhone, 0, notice));
      return { session, replies };
    }

    const captured = table ? { mesa: table.name, _checkout_table_id: tableId } : {};
    const moved = await query(
      `UPDATE sessions SET step = 'CHECKOUT_NOMBRE_LOCAL', captured_data = $2, last_interaction = NOW()
       WHERE id = $1 AND step = $3`,
      [session.id, JSON.stringify(captured), checkoutTableStep],
    );
    if (moved.rowCount) await emit(sendWhatsAppText(waConfig, input.fromPhone, "¿A qué nombre dejamos el pedido para comer en el local?"));
    return { session, replies };
  }

  if (["CHECKOUT_NOMBRE_LOCAL", "CHECKOUT_NOMBRE_RECOGIDA"].includes(session.step) &&
      textValue && selectedProduct?.type === "fisico" && !input.interactiveId && !input.location) {
    const fulfillment = session.step === "CHECKOUT_NOMBRE_RECOGIDA" ? "pickup" : "dine_in";
    await reviewOrCreateOrder(business, session, selectedProduct, { ...session.captured_data, nombre: textValue }, waConfig, emit, fulfillment);
    return { session, replies };
  }

  if (session.step === "CHECKOUT_NOMBRE" && textValue) {
    const captured: Record<string, string> = { ...(session.captured_data || {}), nombre: textValue };
    const phoneKey = resolveCustomerPhoneKey(input.fromPhone, captured.contactPhone);
    await upsertCustomer(business.id, phoneKey, {
      cedula: captured.cedula || null,
      nombre: textValue,
    });
    if (selectedProduct?.type === "digital") {
      await updateSession(session.id, { step: "CHECKOUT_CORREO", capturedData: captured });
      await emit(
        sendWhatsAppText(
          waConfig,
          input.fromPhone,
          `Gracias, ${textValue}. Escribe tu *correo electrónico* para enviarte respaldo:`
        )
      );
    } else {
      await updateSession(session.id, { step: "CHECKOUT_CIUDAD", capturedData: captured });
      await emit(
        sendWhatsAppText(waConfig, input.fromPhone, `Gracias, ${textValue}. ¿En qué *ciudad* recibes el envío?`)
      );
    }
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CORREO" && textValue && selectedProduct) {
    const captured = { ...(session.captured_data || {}), correo: textValue };
    await reviewOrCreateOrder(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  if (session.step === "CHECKOUT_CIUDAD" && (textValue || input.location) && selectedProduct) {
    if (input.location) {
      const captured: Record<string, string> = {
        ...(session.captured_data || {}),
        ciudad: session.captured_data?.ciudad || "Ubicación GPS",
        direccion:
          input.location.address ||
          `GPS (${input.location.lat.toFixed(5)}, ${input.location.lng.toFixed(5)})`,
        customer_lat: String(input.location.lat),
        customer_lng: String(input.location.lng),
      };
      await reviewOrCreateOrder(business, session, selectedProduct, captured, waConfig, emit);
      return { session, replies };
    }
    const captured = { ...(session.captured_data || {}), ciudad: textValue };
    await updateSession(session.id, { step: "CHECKOUT_DIRECCION", capturedData: captured });
    await emit(
      sendWhatsAppText(
        waConfig,
        input.fromPhone,
        input.storefront
          ? `Perfecto (${textValue}). Escribe tu *dirección exacta y barrio* para el envío:`
          : `Perfecto (${textValue}). Ahora escribe tu *dirección exacta y barrio*, o envíanos tu 📍 *Ubicación de WhatsApp* (clip 📎 → Ubicación) para medir la distancia:`
      )
    );
    return { session, replies };
  }

  if ((session.step === "TURNO_NOMBRE" && textValue) || input.interactiveId === "USAR_MIS_DATOS_TURNO") {
    const { serviceId, serviceName, servicePrice, date, time } = session.captured_data || {};
    const finalName = input.interactiveId === "USAR_MIS_DATOS_TURNO"
      ? session.captured_data?.nombre || "Cliente"
      : textValue;
    if (!serviceId || !date || !time || !finalName) {
      await sendWelcome();
      return { session, replies };
    }
    if (await checkExistingActiveTurn(date)) {
      return { session, replies };
    }
    try {
      const nextTurnRes = await query<{ next_num: number }>(
        `SELECT COALESCE(MAX(turn_number), 0) + 1 AS next_num
         FROM appointments
         WHERE business_id = $1 AND appointment_date = $2`,
        [business.id, date]
      );
      const turnNumber = nextTurnRes.rows[0]?.next_num || 1;

      const queueBefore = await getQueueForDate(business.id, business, date);
      const finalTime =
        (business.appointment_mode || "queue") === "queue"
          ? queueBefore.nextEstimatedTime
          : time;

      await query(
        `INSERT INTO appointments (business_id, session_id, service_id, customer_phone, customer_name, appointment_date, appointment_time, turn_number, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'confirmed', 'whatsapp')`,
        [business.id, session.id, serviceId, session.phone, finalName, date, finalTime, turnNumber]
      );
      await upsertCustomer(business.id, session.phone, { nombre: finalName });
      await updateSession(session.id, {
        step: "TURNO_CONFIRMADO",
        capturedData: { ...(session.captured_data || {}), nombre: finalName },
      });
      const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
      const liveLink = business.slug ? `\n📺 Ver fila en vivo: ${appBase}/turnos/${business.slug}` : "";
      const aheadCount = queueBefore.waiting.length + (queueBefore.current ? 1 : 0);
      const timeDetails =
        (business.appointment_mode || "queue") === "queue"
          ? `⏰ Atención aprox.: *${finalTime}* (~${queueBefore.nextWaitMin} min · ${aheadCount} delante)`
          : `⏰ Hora: *${finalTime}*`;
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          `✅ *¡Turno confirmado!*\n\n🎫 Turno del día: *#${turnNumber}*\n👤 Cliente: ${finalName}\n✂️ Servicio: *${serviceName}*\n💰 Valor: ${formatMoney(servicePrice || 0, business.currency)}\n📅 Fecha: *${date}*\n${timeDetails}${liveLink}\n\nTe avisaremos por este chat cuando sea tu turno.`,
          [
            { id: "VER_FILA_TURNOS", title: "📊 Turno actual" },
            { id: "VOLVER_INICIO", title: "Menú principal" },
          ]
        )
      );
      if (business.alert_phone && !waConfig.dryRun) {
        await sendWhatsAppText(
          waConfig,
          business.alert_phone,
          `📅 Nuevo turno *#${turnNumber}* en *${business.name}*\nCliente: ${finalName} (${session.phone})\nServicio: ${serviceName}\nFecha: ${date} · ${finalTime}`
        );
      }
    } catch {
      await emit(
        sendWhatsAppButtons(
          waConfig,
          input.fromPhone,
          "⚠️ Alguien acaba de tomar ese mismo horario hace un segundo. Por favor elige otro horario:",
          [{ id: "AGENDAR_TURNO", title: "📅 Elegir otro horario" }]
        )
      );
    }
    return { session, replies };
  }

  if (session.step === "CHECKOUT_DIRECCION" && (textValue || input.location) && selectedProduct) {
    let customerLat = "";
    let customerLng = "";
    let addrText = textValue;

    if (input.location) {
      customerLat = String(input.location.lat);
      customerLng = String(input.location.lng);
      addrText =
        input.location.address ||
        `GPS (${input.location.lat.toFixed(5)}, ${input.location.lng.toFixed(5)})`;
    } else if (textValue && (!input.storefront || business.shipping_mode === "distance")) {
      const ciudad = session.captured_data?.ciudad || "";
      const geo = await geocodeAddress(`${textValue}, ${ciudad}, Colombia`);
      if (geo) {
        customerLat = String(geo.lat);
        customerLng = String(geo.lng);
      }
    }

    const captured: Record<string, string> = {
      ...(session.captured_data || {}),
      direccion: addrText,
      customer_lat: customerLat,
      customer_lng: customerLng,
    };
    const zones = parseShippingZones(business.shipping_zones);
    if (business.shipping_mode === "zones" && zones.length > 0) {
      await updateSession(session.id, { step: "CHECKOUT_ZONA", capturedData: captured });
      await emit(
        sendWhatsAppList(
          waConfig,
          input.fromPhone,
          "Selecciona tu *zona o tipo de entrega* para calcular el domicilio:",
          "Elegir Zona",
          "Zonas de entrega",
          zones.slice(0, 10).map((z, idx) => ({
            id: `ZONA_${idx}`,
            title: z.label,
            description: z.cost === 0 ? "Gratis / Recoger" : formatMoney(z.cost, business.currency),
          }))
        )
      );
      return { session, replies };
    }
    await reviewOrCreateOrder(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  if (session.step === "CHECKOUT_ZONA" && input.interactiveId?.startsWith("ZONA_") && selectedProduct) {
    const idx = Number(input.interactiveId.replace("ZONA_", ""));
    const zones = parseShippingZones(business.shipping_zones);
    const chosen = zones[idx];
    const captured = {
      ...(session.captured_data || {}),
      zona: chosen?.label || "Zona",
      shipping_override: String(chosen?.cost ?? 0),
    };
    await reviewOrCreateOrder(business, session, selectedProduct, captured, waConfig, emit);
    return { session, replies };
  }

  // Fallback determinístico: mantener al cliente en su paso actual y reenviar sus opciones
  const rawSavedMenu = (session.captured_data as Record<string, unknown>)?._menu as
    | SavedMenuPrompt
    | null
    | undefined;
  if (rawSavedMenu && (rawSavedMenu.buttons?.length || rawSavedMenu.rows?.length)) {
    const invalidLabel = trimmedText || input.interactiveId || "Esa";
    const retryBody = `⚠️ *"${invalidLabel}" no es una opción válida.*\nElige una opción de la lista actual:\n\n${rawSavedMenu.body}`;
    await emit(
      rawSavedMenu.kind === "list" && rawSavedMenu.rows?.length
        ? sendWhatsAppList(
            waConfig,
            input.fromPhone,
            retryBody,
            rawSavedMenu.buttonLabel || "Ver opciones",
            rawSavedMenu.sectionTitle || "Opciones",
            rawSavedMenu.rows
          )
        : sendWhatsAppButtons(
            waConfig,
            input.fromPhone,
            retryBody,
            rawSavedMenu.buttons || []
          ),
      false
    );
    return { session, replies };
  }

  await emit(
    sendWhatsAppButtons(
      waConfig,
      input.fromPhone,
      "Usa los botones para avanzar en el catálogo o escribe *menu* para empezar de nuevo 👇",
      [
        { id: "VOLVER_INICIO", title: "Ver menú" },
        { id: "MODO_ASESOR", title: "Hablar con asesor" },
      ]
    )
  );
  return { session, replies };
}

async function reviewOrCreateOrder(
  business: BusinessRow,
  session: SessionRow,
  product: ProductRow,
  captured: Record<string, string>,
  waConfig: WhatsAppSendConfig,
  emit: (p: Promise<OutboundUiMessage & { waMessageId?: string }>, persistMenu?: boolean) => Promise<void>,
  fulfillmentMode: OrderFulfillment = "delivery",
  confirmation?: { id: string; publicDemo?: boolean; observations?: string | null },
) {
  const mode = business.shipping_mode || "on_delivery";
  const local = isLocalFulfillment(fulfillmentMode);
  const needsDelivery = product.type === "fisico" && !local;
  const finalCaptured: Record<string, string> = Object.fromEntries(
    Object.entries(captured).filter(([k, v]) => !k.startsWith("_") && typeof v === "string")
  ) as Record<string, string>;

  // Calcular distancia con OpenStreetMap / OSRM si el negocio y el cliente tienen coordenadas
  if (
    needsDelivery &&
    !confirmation &&
    business.store_lat != null &&
    business.store_lng != null &&
    finalCaptured.customer_lat &&
    finalCaptured.customer_lng
  ) {
    const route = await calculateDeliveryRoute(
      Number(business.store_lat),
      Number(business.store_lng),
      Number(finalCaptured.customer_lat),
      Number(finalCaptured.customer_lng)
    );
    finalCaptured.distance_km = String(route.distanceKm);
    if (route.durationMin) finalCaptured.duration_min = String(route.durationMin);
  }

  let shipping = 0;
  if (needsDelivery) {
    if (mode === "zones" && finalCaptured.shipping_override !== undefined) {
      shipping = Number(finalCaptured.shipping_override || 0);
    } else if (mode === "distance" && finalCaptured.distance_km) {
      shipping = calculateDistanceShippingCost(
        Number(finalCaptured.distance_km),
        Number(business.price_per_km ?? 2000),
        Number(business.min_shipping_cost ?? 4000),
        business.currency
      );
    } else if (mode === "fixed") {
      shipping = Number(business.shipping_cost || 0);
    } else {
      shipping = 0;
    }
  }
  const shippingPending = needsDelivery && (mode === "on_delivery" || (mode === "distance" && !finalCaptured.distance_km));
  const currency = business.currency || "COP";
  const fulfillment = product.type === "fisico" ? orderFulfillmentLabels[fulfillmentMode] : "Entrega digital";
  const dineIn = product.type === "fisico" && fulfillmentMode === "dine_in";
  const tableId = dineIn ? captured._checkout_table_id || null : null;
  const tableDetail = dineIn ? finalCaptured.mesa || "Sin mesa" : "";
  const detail = [
    finalCaptured.nombre,
    tableDetail,
    local ? business.store_address : needsDelivery ? [finalCaptured.direccion, finalCaptured.ciudad].filter(Boolean).join(", ") : "",
  ].filter(Boolean).join("\n");
  const notifyPanel = !confirmation?.publicDemo && !business.demo_profile;
  const created = await withTransaction(async (client) => {
    const { rows: [current] } = await client.query<SessionRow>(
      "SELECT * FROM sessions WHERE id = $1 FOR UPDATE", [session.id]
    );
    if (!current || current.step !== session.step || current.selected_product_id !== product.id) {
      return { kind: "changed" } as const;
    }
    const previous = readCheckoutReview(current.step, current.captured_data?._order_review);
    if (confirmation && previous?.id !== confirmation.id) return { kind: "changed" } as const;
    if (dineIn && (tableId || finalCaptured.mesa)) {
      const table = tableId && tableIdPattern.test(tableId) ? await client.query(
        `SELECT id FROM restaurant_tables WHERE id = $1 AND business_id = $2 AND active ${confirmation ? "FOR UPDATE" : "FOR SHARE"}`,
        [tableId, business.id],
      ) : null;
      if (!table?.rowCount) {
        await client.query(
          "UPDATE sessions SET step = $2, captured_data = '{}'::jsonb, last_interaction = NOW() WHERE id = $1",
          [session.id, checkoutTableStep],
        );
        return { kind: "table_unavailable" } as const;
      }
    }
    const openBill = tableId ? await lockOpenTableBill(client, tableId) : null;
    if (openBill && openBill.currency !== currency) return { kind: "bill_currency" } as const;
    const observations = confirmation?.observations === undefined ? previous?.observations ?? null : confirmation.observations;
    const hasCart = product.type === "fisico" && current.cart_items.length > 0;
    const requested = hasCart ? current.cart_items : [{ productId: product.id, quantity: 1 }];
    const reserveStock = Boolean(confirmation && tableId);
    const lines = product.type === "fisico" ? await loadCartLines(business.id, requested, client, reserveStock) : [];
    if (lines.some((line) => line.unavailable)) {
      return { kind: "unavailable", hasCart } as const;
    }
    let digitalPrice = Number(product.price);
    let digitalDelivery: ReturnType<typeof productDigitalDelivery> = null;
    if (product.type === "digital") {
      const { rows: [available] } = await client.query<DigitalDeliveryFields & { price: string }>(
        `SELECT price, delivery_kind, delivery_url, delivery_asset_id, delivery_license
         FROM products WHERE id = $1 AND business_id = $2 AND active AND type = 'digital' FOR SHARE`,
        [product.id, business.id]
      );
      if (!available || business.enable_digital === false) return { kind: "unavailable", hasCart } as const;
      digitalDelivery = productDigitalDelivery(available);
      if (!digitalDelivery) return { kind: "unavailable", hasCart } as const;
      digitalPrice = Number(available.price);
    }
    const items: OrderItem[] = product.type === "fisico"
      ? lines.map(({ productId, quantity, name, unitPrice, options }) => ({ productId, quantity, name, unitPrice, ...(options?.length ? { options } : {}) }))
      : [{ productId: product.id, quantity: 1, name: product.name, unitPrice: digitalPrice }];
    const subtotal = itemSubtotal(items);
    const total = (Math.round(subtotal * 100) + Math.round(shipping * 100)) / 100;
    if (Math.round(total * 100) > maxOrderCents) return { kind: "too_large", hasCart } as const;
    if (!confirmation || !previous || (captured._checkout_bill_id && captured._checkout_bill_id !== openBill?.id) ||
        previous.total !== total || previous.shipping !== shipping ||
        previous.currency !== currency ||
        previous.fulfillment !== fulfillment || previous.fulfillmentMode !== fulfillmentMode ||
        previous.shippingPending !== shippingPending || previous.detail !== detail ||
        JSON.stringify(previous.items) !== JSON.stringify(items)) {
      const review: CheckoutReview = {
        id: randomUUID(), items, currency, subtotal, shipping, total, shippingPending, fulfillment, fulfillmentMode, detail, observations,
      };
      await client.query(
        "UPDATE sessions SET step = $2, captured_data = $3, last_interaction = NOW() WHERE id = $1",
        [session.id, orderReviewStep, JSON.stringify({
          ...finalCaptured, ...(tableId ? { _checkout_table_id: tableId } : {}),
          ...(openBill ? { _checkout_bill_id: openBill.id } : {}), _order_review: JSON.stringify(review),
        })]
      );
      return { kind: "review", review } as const;
    }
    const round = tableId ? await appendTableBillRound(client, openBill, {
      tableId, businessId: business.id, requestId: confirmation.id, currency,
      items: items.map((item, index) => ({ ...item, reservedStock: lines[index].trackStock })),
      session: current, customerData: finalCaptured, observations, notifyPanel,
    }) : null;
    if (round && round.kind !== "added") {
      return round.kind === "currency" ? { kind: "bill_currency" } as const : { kind: "too_large", hasCart } as const;
    }
    const order = round ? { id: round.orderId } : (await client.query<{ id: string }>(
      `INSERT INTO orders (business_id, session_id, product_id, customer_phone, type, subtotal, shipping, total, status, customer_data, items, fulfillment_mode, currency, panel_alert_at, observations)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10, $11, $12, CASE WHEN $13 THEN NOW() END, $14)
       RETURNING id`,
      [business.id, session.id, items[0].productId, session.phone, product.type, subtotal, shipping, total,
        JSON.stringify(finalCaptured), JSON.stringify(items), product.type === "fisico" ? fulfillmentMode : null,
        currency, notifyPanel, observations]
    )).rows[0];
    if (digitalDelivery) await snapshotDigitalDelivery(client, order.id, digitalDelivery);
    await client.query(
      `UPDATE sessions SET step = 'ESPERANDO_PAGO', captured_data = $2, cart_items = $3,
              contact_name = CASE WHEN phone LIKE 'web:%' THEN COALESCE($4, contact_name) ELSE contact_name END,
              last_interaction = NOW() WHERE id = $1`,
      [session.id, JSON.stringify(finalCaptured), JSON.stringify(hasCart ? [] : current.cart_items), finalCaptured.nombre || null]
    );
    return { kind: "created", order, items, total, billTotal: round?.total ?? null } as const;
  });
  if (created.kind === "changed") return;
  if (created.kind === "table_unavailable") {
    await emit(sendCheckoutTables(business.id, waConfig, session.phone, 0, "Esa mesa ya no está disponible."));
    return;
  }
  if (created.kind === "bill_currency") {
    await emit(sendWhatsAppText(waConfig, session.phone, "El negocio debe cerrar la cuenta anterior de esta mesa antes de agregar productos en otra moneda."), false);
    return;
  }
  if (created.kind === "review") {
    const { review } = created;
    const changed = confirmation ? "El pedido cambió. Revisa el resumen actualizado.\n\n" : "";
    const products = orderProductNames(review.items, product.name);
    const shippingNote = review.shippingPending ? "\nDomicilio por confirmar."
      : review.shipping > 0 ? `\nDomicilio ${formatMoney(review.shipping, business.currency)}` : "";
    const notePrompt = isStorefrontPhone(session.phone) ? "" : "\nSi necesitas indicar algo al negocio, escribe «Observación: » seguido de tu nota.";
    const summary = `${changed}*Revisa tu pedido*\n${products.length > 300 ? `${review.items.length} productos en el carrito` : products}\n${review.fulfillment}${detail ? `\n${detail}` : ""}${shippingNote}\n\n${review.shippingPending ? "Total de productos" : "Total"} *${formatMoney(review.total, business.currency)}*${notePrompt}\n\nConfirma para enviarlo al negocio.`;
    await emit(sendWhatsAppButtons(waConfig, session.phone, summary, [
      { id: reviewAction(review.id, "ENVIAR"), title: "Confirmar y enviar" },
      { id: reviewAction(review.id, "VOLVER"), title: "Volver a editar" },
    ]));
    return;
  }
  if (created.kind === "unavailable" || created.kind === "too_large") {
    await updateSession(session.id, { step: created.hasCart ? "CARRITO" : "CATALOGO" });
    await emit(sendWhatsAppButtons(
      waConfig, session.phone, created.kind === "too_large"
        ? "El total supera el máximo del pedido. Ajusta las unidades antes de continuar."
        : created.hasCart ? "Cambió la disponibilidad de un producto o de sus opciones. Revisa el carrito antes de continuar."
        : "Este producto ya no está disponible.",
      created.hasCart ? cartButtons : [{ id: product.type === "digital" ? "CAT_DIGITAL" : "CAT_FISICO", title: "Ver catálogo" }]
    ));
    return;
  }
  const { order: { id: fullOrderId }, items, total } = created;
  if (notifyPanel) after(async () => {
    await notifyOrderCreated(business.id, fullOrderId, dineIn ? finalCaptured.mesa : undefined, created.billTotal !== null ? "round" : undefined)
      .catch(() => console.error("[Aviso de pedido] No se pudo enviar el aviso"));
  });
  const productsLabel = orderProductNames(items, product.name);
  const orderSummary = productsLabel.length > 260
    ? `${items.reduce((count, item) => count + item.quantity, 0)} unidades (ver detalle del pedido)`
    : productsLabel;
  const orderId = fullOrderId.slice(0, 8).toUpperCase();
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");

  const trackingLine =
    product.type === "fisico" && (local || business.delivery_tracking_enabled !== false)
      ? `\n\n📍 *Sigue tu pedido en tiempo real aquí:*\n${appBase}/pedido/${fullOrderId}`
      : "";

  const customerPhoneKey = resolveCustomerPhoneKey(session.phone, finalCaptured.contactPhone);
  await upsertCustomer(business.id, customerPhoneKey, {
    cedula: finalCaptured.cedula,
    nombre: finalCaptured.nombre,
    correo: finalCaptured.correo,
    ciudad: finalCaptured.ciudad,
    direccion: finalCaptured.direccion,
    lat: finalCaptured.customer_lat ? Number(finalCaptured.customer_lat) : null,
    lng: finalCaptured.customer_lng ? Number(finalCaptured.customer_lng) : null,
  });

  const distTag = finalCaptured.distance_km ? ` · 📏 ${finalCaptured.distance_km} km` : "";
  const fulfillmentLine =
    local
      ? `📍 *${orderFulfillmentLabels[fulfillmentMode]}*${tableDetail ? `\n${tableDetail}` : ""}${business.store_address ? `\n${business.store_address}` : ""}`
      : mode === "on_delivery"
      ? `🛵 Domicilio (${finalCaptured.ciudad || ""}${distTag}): *Según recorrido*`
      : mode === "distance"
      ? finalCaptured.distance_km
        ? `🛵 Domicilio (${finalCaptured.distance_km} km): ${formatMoney(shipping, business.currency)}`
        : `🛵 Domicilio (${finalCaptured.ciudad || ""}): *Se confirma según ubicación*`
      : mode === "zones"
      ? `🛵 Domicilio (${finalCaptured.zona || finalCaptured.ciudad}${distTag}): ${shipping === 0 ? "Gratis" : formatMoney(shipping, business.currency)}`
      : `🛵 Envío (${finalCaptured.ciudad}${distTag}): ${formatMoney(shipping, business.currency)}`;

  const summary =
    product.type === "digital"
      ? `🧾 *Pedido #${orderId}*\nProducto: ${product.name}\nTotal a pagar: *${formatMoney(total, business.currency)}*`
      : `🧾 *Pedido #${orderId}*\nProductos: ${orderSummary}\n${fulfillmentLine}\nTotal productos${shipping > 0 ? " + domicilio" : ""}: *${formatMoney(total, business.currency)}*${trackingLine}`;

  if (created.billTotal !== null) {
    await emit(sendWhatsAppButtons(waConfig, session.phone,
      `Enviamos estos productos a cocina para *${finalCaptured.mesa}*.\n${orderSummary}\n\nTotal de la comanda: *${formatMoney(created.billTotal, currency)}*${trackingLine}`,
      [{ id: "CAT_FISICO", title: "Agregar productos" }, { id: `COMANDA_CUENTA_${fullOrderId}`, title: "Pedir la cuenta" }],
    ));
  } else await emit(
    sendWhatsAppButtons(waConfig, session.phone, `${summary}\n\n¿Cómo quieres pagar?`, [
      ...(product.type === "fisico" && business.cash_on_delivery_enabled !== false
        ? [{ id: `PAGO_cash_${fullOrderId}`, title: local ? paymentMethodLabel("cash", null, fulfillmentMode) : "Efectivo al recibir" }] : []),
      { id: `PAGO_transfer_${fullOrderId}`, title: paymentMethodLabel("transfer") },
      ...(orderWompiCheckoutUrl(business, fullOrderId, total)
        ? [{ id: `PAGO_wompi_${fullOrderId}`, title: "Tarjeta en línea" }] : []),
    ])
  );

  // Notificar al dueño si tiene alert_phone configurado
  if (business.alert_phone && !waConfig.dryRun) {
    const fulfillmentNote = product.type === "fisico" ? `\nModalidad: ${fulfillment}${tableDetail ? ` · ${tableDetail}` : ""}` : "";
    await sendWhatsAppText(
      waConfig,
      business.alert_phone,
      `🔔 ${created.billTotal !== null ? "Nueva tanda en comanda" : "Nuevo pedido"} #${orderId} en *${business.name}*\nCliente: ${finalCaptured.nombre || session.phone}${fulfillmentNote}\nProductos: ${productsLabel}${distTag}\nTotal: ${formatMoney(total, business.currency)}`
    );
  }
}

export async function fulfillOrderPaid(orderId: string, dryRun = false, paymentRef?: string, options?: { reviewPanel?: boolean }) {
  const orderRes = await query<{
    id: string;
    business_id: string;
    session_id: string;
    product_id: string;
    customer_phone: string;
    type: "digital" | "fisico";
    status: string;
    restaurant_table_id: string | null;
    is_table_bill: boolean;
    payment_method: PaymentMethod | null;
    fulfillment_mode: OrderFulfillment | null;
    paid_at: string | null;
    total: string;
    customer_data: Record<string, string>;
    items: OrderItem[];
  }>("SELECT * FROM orders WHERE id = $1", [orderId]);

  if (orderRes.rowCount === 0) throw new Error("Pedido no encontrado");
  const order = orderRes.rows[0];
  if (order.is_table_bill) return { alreadyPaid: Boolean(order.paid_at) };
  const payableAfterPreparation = order.payment_method === "cash" || order.restaurant_table_id !== null;
  if (order.paid_at || (order.status !== "pending" && (!payableAfterPreparation || order.status === "cancelled"))) {
    return { alreadyPaid: true };
  }

  const [bizRes, prodRes] = await Promise.all([
    query<BusinessRow>("SELECT * FROM businesses WHERE id = $1", [order.business_id]),
    query<ProductRow>("SELECT * FROM products WHERE id = $1", [order.product_id]),
  ]);

  const business = bizRes.rows[0];
  const product = prodRes.rows[0];
  if (!business || !product) throw new Error("Negocio o producto no encontrado");

  const approved = await withTransaction(async (client) => {
    const { rows: [payment] } = await client.query<{ payment_method: PaymentMethod | null }>(
      `UPDATE orders
       SET status = CASE WHEN status = 'pending' THEN 'paid' ELSE status END,
           status_updated_at = CASE WHEN status = 'pending' THEN NOW() ELSE status_updated_at END,
           paid_at = NOW(), payment_ref = COALESCE($2, payment_ref),
           panel_reviewed_at = CASE WHEN $3 AND panel_alert_at IS NOT NULL THEN COALESCE(panel_reviewed_at, NOW()) ELSE panel_reviewed_at END
       WHERE id = $1 AND paid_at IS NULL
         AND (status = 'pending' OR ((payment_method = 'cash' OR restaurant_table_id IS NOT NULL)
           AND status IN ('preparing', 'ready', 'on_the_way', 'shipped', 'delivered')))
         AND ($2::text IS NULL OR (status = 'pending' AND payment_ref = 'ORD_' || id::text
           AND (payment_method IS NULL OR payment_method = 'wompi')))
       RETURNING payment_method`,
      [order.id, paymentRef || null, Boolean(options?.reviewPanel)]
    );
    if (!payment) return null;
    if (order.type === "fisico" && !order.restaurant_table_id) {
      const stockItems = order.items.length ? [...order.items] : [{ productId: product.id, quantity: 1 }];
      stockItems.sort((a, b) => a.productId.localeCompare(b.productId));
      for (const item of stockItems) {
        await client.query(
          "UPDATE products SET stock = GREATEST(stock - $2, 0) WHERE id = $1 AND business_id = $3 AND track_stock",
          [item.productId, item.quantity, order.business_id]
        );
      }
    }
    let digitalAccess: DigitalAccess | null = null;
    if (order.type === "digital") {
      const { rows: [saved] } = await client.query<DigitalAccess>(
        "SELECT token, kind FROM digital_order_deliveries WHERE order_id = $1", [order.id],
      );
      digitalAccess = saved ?? null;
      if (!digitalAccess) {
        const { rows: [current] } = await client.query<DigitalDeliveryFields>(
          "SELECT delivery_kind, delivery_url, delivery_asset_id, delivery_license FROM products WHERE id = $1 FOR SHARE",
          [order.product_id],
        );
        const delivery = current && productDigitalDelivery(current);
        if (delivery) digitalAccess = await snapshotDigitalDelivery(client, order.id, delivery);
      }
      if (digitalAccess) await client.query("UPDATE orders SET status = 'delivered', status_updated_at = NOW() WHERE id = $1", [order.id]);
    }
    return { ...payment, digitalAccess };
  });
  if (!approved) return { alreadyPaid: true };

  const webOrder = isStorefrontPhone(order.customer_phone);
  const whatsapp = !dryRun && !webOrder ? await orderWhatsAppConversation(order.id) : null;
  const waConfig = buildWhatsAppConfig(business, !whatsapp?.verified);
  const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(/\/$/, "");
  const shortId = order.id.slice(0, 8).toUpperCase();
  let deliveredMessage: OutboundUiMessage;
  if (order.type === "digital") {
    const access = approved.digitalAccess;
    const msg = `✅ *¡Pago confirmado (#${shortId})!*\nGracias por comprar *${order.items[0]?.name ?? product.name}*.`;
    const url = access ? `${appBase}${digitalAccessPath(access)}` : null;
    const sent = access && url
      ? webOrder
        ? await sendWhatsAppCtaUrl(waConfig, order.customer_phone, msg, digitalAccessLabel(access.kind), url)
        : await sendWhatsAppText(waConfig, order.customer_phone, `${msg}\n\n${digitalAccessLabel(access.kind)}:\n${url}`)
      : await sendWhatsAppText(waConfig, order.customer_phone, `${msg}\nEl negocio tiene pendiente enviarte el acceso digital.`);

    await saveMessage({
      businessId: business.id,
      sessionId: order.session_id,
      direction: "outbound",
      sender: "bot",
      msgType: sent.msgType,
      content: sent.text,
      waMessageId: sent.waMessageId,
      ui: webOrder ? storefrontReply(sent) : undefined,
    });
    deliveredMessage = sent;
  } else {
    const local = isLocalFulfillment(order.fulfillment_mode);
    const trackLine =
      local || business.delivery_tracking_enabled !== false
        ? `\n\n📍 Sigue tu pedido en vivo:\n${appBase}/pedido/${order.id}`
        : "";
    const preparation = local
      ? order.fulfillment_mode === "pickup"
        ? "Tu pedido es para recoger en el local. Te avisaremos cuando puedas pasar por él."
        : "Tu pedido es para comer en el local. Te avisaremos cuando esté listo."
      : `Tu pedido de *${orderProductNames(order.items, product.name)}* pasó a cocina/preparación para envío hacia *${order.customer_data?.direccion || ""}, ${order.customer_data?.ciudad || ""}*. Te avisaremos por aquí cada avance.`;
    const msg = `✅ *¡Pago confirmado (#${shortId})!*\n${approved.payment_method === "cash"
      ? "Registramos tu pago en efectivo. ¡Gracias por tu compra!"
      : `${preparation}${trackLine}`}`;
    const sent = await sendWhatsAppText(waConfig, order.customer_phone, msg);
    await saveMessage({
      businessId: business.id,
      sessionId: order.session_id,
      direction: "outbound",
      sender: "bot",
      msgType: sent.msgType,
      content: sent.text,
      waMessageId: sent.waMessageId,
      ui: webOrder ? storefrontReply(sent) : undefined,
    });
    deliveredMessage = sent;
  }

  let receiptDelivery: "whatsapp" | "storefront" | "manual" | "failed" = "manual";
  try {
    const storefrontOrder = /^web:[0-9a-f]{64}$/.test(order.customer_phone);
    const canSendWhatsApp = !waConfig.dryRun && whatsapp?.open;
    if (storefrontOrder || canSendWhatsApp) {
      const { documentUrl, documentFilename } = await publishOrderReceipt(order.id, business.id);
      const message = `Comprobante de pago del pedido #${shortId}`;
      if (storefrontOrder) {
        await saveMessage({
          businessId: business.id, sessionId: order.session_id, direction: "outbound", sender: "bot",
          msgType: "document", content: message, ui: { documentUrl, documentFilename },
        });
        receiptDelivery = "storefront";
      } else {
        const sent = await sendWhatsAppDocument(waConfig, order.customer_phone, message, documentUrl, documentFilename, true);
        receiptDelivery = sent.waMessageId && !sent.sendError ? "whatsapp" : "failed";
        await saveMessage({
          businessId: business.id, sessionId: order.session_id, direction: "outbound", sender: "bot",
          msgType: "document", content: receiptDelivery === "whatsapp" ? message : `${message}\n⚠️ [Error envío WhatsApp: ${sent.sendError || "El proveedor no confirmó el envío del PDF."}]`,
          waMessageId: sent.waMessageId,
        });
      }
    }
  } catch {
    receiptDelivery = "failed";
    console.error("[Comprobante de pago] No se pudo preparar o enviar el PDF", order.id);
  }

  if (business.alert_phone && !waConfig.dryRun) {
    await sendWhatsAppText(
      waConfig,
      business.alert_phone,
      `💸 *Pago confirmado Pedido #${shortId}* en *${business.name}* (${formatMoney(order.total, business.currency)}).${order.type === "digital"
        ? approved.digitalAccess ? " Entrega digital disponible." : " La entrega digital está pendiente."
        : approved.payment_method === "cash" ? " Cobro en efectivo registrado." : " Ya puedes pasarlo a preparación."}`
    );
  }

  await query(
    `UPDATE sessions SET step = 'ENTREGADO', bot_paused = (advisor_media_started_at IS NOT NULL),
       advisor_previous_pause = CASE WHEN advisor_media_started_at IS NOT NULL THEN FALSE ELSE advisor_previous_pause END,
       last_interaction = NOW()
     WHERE id = $1 AND step IN ('ESPERANDO_PAGO', 'ESPERANDO_COMPROBANTE', 'MODO_HUMANO')
       AND (advisor_requested_at IS NULL OR phone LIKE 'web:%')
       AND $2 = (SELECT id FROM orders WHERE session_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1)`,
    [order.session_id, order.id]
  );
  return { ok: true, deliveredMessage, receiptDelivery, simulated: Boolean(waConfig.dryRun) };
}

async function orderWhatsAppConversation(orderId: string) {
  const { rows: [conversation] } = await query<{ verified: boolean | null; open: boolean }>(
    `SELECT (SELECT NULLIF(m.wa_message_id, '') IS NOT NULL FROM messages m
             WHERE m.session_id = o.session_id AND m.direction = 'inbound' AND m.created_at <= o.created_at
             ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS verified,
        EXISTS (SELECT 1 FROM messages m WHERE m.session_id = o.session_id AND m.direction = 'inbound'
          AND NULLIF(m.wa_message_id, '') IS NOT NULL AND m.created_at > NOW() - INTERVAL '24 hours') AS open
     FROM orders o WHERE o.id = $1 AND o.customer_phone ~ '^[+]?[1-9][0-9]{6,14}$'`,
    [orderId],
  );
  return conversation;
}
