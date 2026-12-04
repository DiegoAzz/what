import { after, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { demoProductImages } from "@/lib/demo-product-images";
import { fulfillOrderPaid, processInboundMessage } from "@/lib/funnel";
import { customerCancellationAllowed } from "@/lib/order-customer-cancellation";
import { invalidOrderObservations, parseOrderObservations } from "@/lib/order-observations";
import type { CartItem } from "@/lib/order-items";
import { readCheckoutReview, reviewAction } from "@/lib/order-review";
import { linkOrderReceipt, notifyOrderReceipt } from "@/lib/panel-push";
import { orderableQuantity, readOptionIds, type ProductOption } from "@/lib/product-options";
import type { StorefrontCatalogPhoto } from "@/lib/storefront-channel";
import { canSwitchStorefrontCategory, catalogImageUrl, readStorefrontCategoryAction } from "@/lib/storefront-catalog";
import { storefrontBusiness, storefrontIdentity, type StorefrontIdentity } from "@/lib/storefront-server";

type Context = { params: Promise<{ slug: string }> };
const maxReceiptBytes = 5 * 1024 * 1024;
const ordersPerPage = 5;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

async function readCatalogPhotos(businessId: string, step: string, actions: string[]) {
  const isProductCatalog = step === "CATALOGO";
  if (!isProductCatalog && step !== "SERVICIOS") return {};
  const prefix = isProductCatalog ? "PROD_" : "SERV_";
  const ids = actions.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)).filter((id) => uuid.test(id));
  if (!ids.length) return {};

  const { rows } = await query<{ id: string; name: string; image_url: string | null }>(
    `SELECT id, name, image_url FROM ${isProductCatalog ? "products" : "services"}
     WHERE business_id = $1 AND active AND id = ANY($2::uuid[])`, [businessId, ids],
  );
  const photos: Record<string, StorefrontCatalogPhoto> = {};
  for (const row of rows) {
    const imageUrl = catalogImageUrl(row.image_url);
    const fallbackUrl = isProductCatalog ? demoProductImages.get(row.name) ?? null : null;
    if (imageUrl || fallbackUrl) photos[`${prefix}${row.id}`] = { imageUrl, fallbackUrl };
  }
  return photos;
}

async function storefrontSession(businessId: string, phone: string | null) {
  if (!phone) return undefined;
  const { rows: [session] } = await query<{
    id: string; step: string; bot_paused: boolean; advisor_requested_at: string | null; advisor_media_started_at: string | null;
    selected_product_id: string | null; cart_items: CartItem[];
    captured_data: { _options?: Array<{ id: string }>; _receiptOrderId?: string; _order_review?: string };
  }>(`SELECT id, step, bot_paused, advisor_requested_at, advisor_media_started_at, selected_product_id, cart_items, captured_data
      FROM sessions WHERE business_id = $1 AND phone = $2`, [businessId, phone]);
  return session;
}

async function readOrderHistory(businessId: string, sessionId: string, requestedPage: string | null) {
  const limit = requestedPage === null ? 25 : ordersPerPage;
  const requested = Number(requestedPage);
  const owned = `(o.session_id = $2 OR EXISTS (SELECT 1 FROM table_bill_rounds r WHERE r.order_id = o.id AND r.session_id = $2))`;
  const { rows: [count] } = await query<{ total: number }>(
    `SELECT COUNT(*)::integer AS total FROM orders o WHERE o.business_id = $1 AND ${owned}`,
    [businessId, sessionId]
  );
  const pages = Math.max(1, Math.ceil(count.total / limit));
  const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, pages) : 1;
  const orders = await query(
    `SELECT o.id, o.items, p.name AS product_name, o.total, o.status, o.fulfillment_mode, o.is_table_bill,
            o.payment_method, o.transfer_provider, o.paid_at, o.created_at,
            (${customerCancellationAllowed}) AS can_cancel,
            CASE WHEN d.token IS NOT NULL THEN jsonb_build_object('token', d.token, 'kind', d.kind) END AS digital_access
     FROM orders o JOIN products p ON p.id = o.product_id
     LEFT JOIN digital_order_deliveries d ON d.order_id = o.id AND o.paid_at IS NOT NULL AND o.status <> 'cancelled'
     WHERE o.business_id = $1 AND ${owned}
     ORDER BY o.created_at DESC, o.id DESC LIMIT $3 OFFSET $4`,
    [businessId, sessionId, limit, (page - 1) * limit]
  );
  return { orders: orders.rows, orderHistory: { page, pages } };
}

async function conversation(businessId: string, identity: StorefrontIdentity | null, ordersPage: string | null) {
  const account = identity?.account ? { name: identity.account.name, email: identity.account.email } : null;
  const session = await storefrontSession(businessId, identity?.phone ?? null);
  if (!session) return NextResponse.json({
    account, messages: [], orders: [], orderHistory: { page: 1, pages: 1 }, actions: [], step: "INICIO", paused: false, advisorWaiting: false, advisorReady: false,
  }, privateResponse);

  const selectedProductId = !session.bot_paused && session.step === "DETALLE" ? session.selected_product_id : null;
  const actions = session.bot_paused ? [] : (session.captured_data?._options ?? []).map(({ id }) => id);
  const [messages, history, product, catalogPhotos] = await Promise.all([
    query(
      `SELECT * FROM (
         SELECT id, sender, content, msg_type, ui_payload, created_at FROM messages
         WHERE business_id = $1 AND session_id = $2
         ORDER BY created_at DESC, id DESC LIMIT 150
       ) recent ORDER BY created_at, id`, [businessId, session.id]
    ),
    readOrderHistory(businessId, session.id, ordersPage),
    selectedProductId && query<{ id: string; price: string; stock: number; track_stock: boolean; order_options: ProductOption[] }>(
      "SELECT id, price, stock, track_stock, order_options FROM products WHERE business_id = $1 AND id = $2 AND type = 'fisico' AND active",
      [businessId, selectedProductId]
    ),
    readCatalogPhotos(businessId, session.step, actions),
  ]);
  const selectedProduct = product ? product.rows[0] : null;
  const quantityInCart = session.cart_items.filter(({ productId }) => productId === selectedProductId)
    .reduce((sum, { quantity }) => sum + quantity, 0);
  return NextResponse.json({
    account,
    messages: messages.rows,
    ...history,
    selectedProduct: selectedProduct ? {
      id: selectedProduct.id, price: selectedProduct.price, options: selectedProduct.order_options,
      available: Math.max(0, orderableQuantity(selectedProduct) - quantityInCart),
    } : null,
    orderReview: session.bot_paused ? null : readCheckoutReview(session.step, session.captured_data?._order_review),
    actions,
    catalogPhotos,
    step: session.step,
    paused: session.bot_paused,
    advisorWaiting: Boolean(session.advisor_requested_at),
    advisorReady: Boolean(session.advisor_media_started_at),
  }, privateResponse);
}

function receiptMediaType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function GET(request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) return NextResponse.json({ error: "Tienda no disponible." }, { status: 404 });
  return conversation(business.id, await storefrontIdentity(business.id, { renew: true }), new URL(request.url).searchParams.get("ordersPage"));
}

export async function POST(request: Request, { params }: Context) {
  const { slug } = await params;
  const business = await storefrontBusiness(slug);
  if (!business) return NextResponse.json({ error: "Tienda no disponible." }, { status: 404 });

  if (Number(request.headers.get("content-length")) > maxReceiptBytes + 16 * 1024) {
    return NextResponse.json({ error: "La imagen excede los 5 MB." }, { status: 413 });
  }
  const existingIdentity = await storefrontIdentity(business.id);
  const session = await storefrontSession(business.id, existingIdentity?.phone ?? null);
  let text: string | undefined;
  let interactiveId: string | undefined;
  let cartQuantity: number | undefined;
  let cartOptionIds: string[] | undefined;
  let observations: string | null | undefined;
  let receiptId: string | undefined;
  let receiptOrderId: string | null = null;

  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    if (session?.step !== "ESPERANDO_COMPROBANTE") {
      return NextResponse.json({ error: "Selecciona Enviar comprobante en el pedido." }, { status: 409 });
    }
    const body = await request.formData().catch(() => null);
    const image = body?.get("receipt");
    if (!(image instanceof File) || image.size > maxReceiptBytes) {
      return NextResponse.json({ error: "Adjunta una imagen JPG, PNG o WEBP de hasta 5 MB." }, { status: 400 });
    }
    const bytes = Buffer.from(await image.arrayBuffer());
    const mediaType = receiptMediaType(bytes);
    if (!mediaType) return NextResponse.json({ error: "El archivo no es una imagen JPG, PNG o WEBP." }, { status: 400 });
    const { rows: [receipt] } = await query<{ id: string; order_id: string }>(
      `WITH latest_order AS (
         SELECT id FROM orders
         WHERE session_id = $1 AND business_id = $4 AND status = 'pending' AND paid_at IS NULL
           AND ($5::uuid IS NULL OR id = $5) AND (payment_method IS NULL OR payment_method = 'transfer')
         ORDER BY created_at DESC, id DESC LIMIT 1
       )
       INSERT INTO storefront_receipts (session_id, media_type, bytes) SELECT $1, $2, $3 FROM latest_order
       RETURNING id, (SELECT id FROM latest_order) AS order_id`,
      [session.id, mediaType, bytes, business.id, session.captured_data?._receiptOrderId ?? null]
    );
    if (!receipt) return NextResponse.json({ error: "El pedido ya no está pendiente de pago." }, { status: 409 });
    receiptId = receipt.id;
    receiptOrderId = receipt.order_id;
    text = "📎 Comprobante de pago adjunto";
  } else {
    const body = await request.json().catch(() => null);
    if (body?.simulatePayment !== undefined) {
      const orderId = body.simulatePayment;
      if (!business.demo_profile) return NextResponse.json({ error: "El pago simulado está disponible en las demos." }, { status: 403 });
      if (typeof orderId !== "string" || !uuid.test(orderId) || !session || !existingIdentity) {
        return NextResponse.json({ error: "Pedido de prueba inválido." }, { status: 400 });
      }
      const { rowCount } = await query(
        "SELECT id FROM orders WHERE business_id = $1 AND session_id = $2 AND id = $3 AND status = 'pending' AND NOT is_table_bill",
        [business.id, session.id, orderId],
      );
      if (!rowCount) return NextResponse.json({ error: "No encontramos un pedido pendiente en tu demo." }, { status: 404 });
      await fulfillOrderPaid(orderId, true);
      return conversation(business.id, existingIdentity, new URL(request.url).searchParams.get("ordersPage"));
    }
    text = typeof body?.text === "string" ? body.text.trim() : undefined;
    interactiveId = typeof body?.action === "string" ? body.action : undefined;
    const repeat = body?.repeatOrderId !== undefined;
    if (repeat) {
      if (typeof body.repeatOrderId !== "string" || !uuid.test(body.repeatOrderId) || text || interactiveId || !session) {
        return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
      }
      if (session.bot_paused) {
        return NextResponse.json({ error: "Termina la atención actual o escribe menú antes de repetir un pedido." }, { status: 409 });
      }
      interactiveId = `REPETIR_PEDIDO_${body.repeatOrderId}`;
      text = `Repetir pedido #${body.repeatOrderId.slice(0, 8).toUpperCase()}`;
    }
    if ((!text && !interactiveId) || (text?.length ?? 0) > 2000) {
      return NextResponse.json({ error: "Escribe un mensaje de hasta 2.000 caracteres." }, { status: 400 });
    }
    const review = session && readCheckoutReview(session.step, session.captured_data?._order_review);
    const canReview = review && (interactiveId === reviewAction(review.id, "ENVIAR") || interactiveId === reviewAction(review.id, "VOLVER"));
    const canBrowseCatalog = business.enable_physical !== false && canSwitchStorefrontCategory(session?.step) &&
      (interactiveId === "CAT_FISICO" || readStorefrontCategoryAction(interactiveId)?.page === 0);
    const isCurrentAction = session?.captured_data?._options?.some(({ id }) => id === interactiveId);
    if (interactiveId && !repeat && (session?.bot_paused || (!canReview && !canBrowseCatalog && !isCurrentAction))) {
      return NextResponse.json({ error: "Esta opción ya cambió. Vuelve a elegir en el chat." }, { status: 409 });
    }
    if (body?.observations !== undefined) {
      if (!review || interactiveId !== reviewAction(review.id, "ENVIAR")) {
        return NextResponse.json({ error: "Añade la observación al confirmar el pedido." }, { status: 400 });
      }
      observations = parseOrderObservations(body.observations);
      if (observations === undefined) return NextResponse.json({ error: invalidOrderObservations }, { status: 400 });
    }
    if (body?.quantity !== undefined) {
      if (!interactiveId?.startsWith("CARRITO_SUMAR_") || !Number.isSafeInteger(body.quantity) || body.quantity < 1) {
        return NextResponse.json({ error: "Elige una cantidad entera mayor que cero." }, { status: 400 });
      }
      cartQuantity = body.quantity;
    }
    if (body?.optionIds !== undefined) {
      const ids = readOptionIds(body.optionIds);
      if (!ids || !interactiveId?.startsWith("CARRITO_SUMAR_")) {
        return NextResponse.json({ error: "Vuelve a elegir las opciones del producto." }, { status: 400 });
      }
      cartOptionIds = ids;
    }
  }

  const identity = existingIdentity ?? await storefrontIdentity(business.id, { create: true });
  if (!identity) throw new Error("No se pudo iniciar la conversación.");
  try {
    const result = await processInboundMessage(business, {
      fromPhone: identity.phone, contactName: identity.account?.name, textBody: text, interactiveId, cartQuantity, cartOptionIds,
      observations, storefront: true, storefrontAccountId: identity.account?.id, receiptId,
    });
    if (result.checkoutAccountRequired) {
      return NextResponse.json({ code: "ACCOUNT_REQUIRED", error: "Inicia sesión o crea una cuenta para continuar con tu pedido." }, { status: 401 });
    }
  } catch (error) {
    if (receiptId) {
      await query(
        `DELETE FROM storefront_receipts r WHERE r.id = $1
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.session_id = r.session_id AND m.ui_payload->>'receiptId' = $1::text)`,
        [receiptId]
      ).catch(() => undefined);
    }
    throw error;
  }
  if (receiptId && receiptOrderId) {
    const orderId = receiptOrderId;
    const firstReceipt = await linkOrderReceipt(business.id, orderId, receiptId).catch(() => {
      console.error("[Aviso de comprobante] No se pudo vincular el comprobante al pedido");
      return false;
    });
    if (firstReceipt && !business.demo_profile) after(async () => {
      await notifyOrderReceipt(business.id, orderId).catch(() => console.error("[Aviso de comprobante] No se pudo enviar el aviso"));
    });
  }
  return conversation(business.id, identity, new URL(request.url).searchParams.get("ordersPage"));
}
