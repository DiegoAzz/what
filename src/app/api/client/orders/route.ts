import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { fulfillOrderPaid } from "@/lib/funnel";
import { restoreReservedTableStock } from "@/lib/order-customer-cancellation";
import { isLocalFulfillment, orderCompletedLabel, type OrderFulfillment } from "@/lib/order-fulfillment";
import { readOrderListFilters } from "@/lib/order-list-filters";
import { orderAttentionGroups, type OrderAttentionGroup, type OrderPanelAlert } from "@/lib/order-attention";
import type { OrderItem } from "@/lib/order-items";
import { notifyOrderReady } from "@/lib/order-ready-push";
import { requireClientBusiness } from "@/lib/tenant";
import { isStorefrontPhone } from "@/lib/storefront-channel";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

const ordersPerPage = 10;

const orderFields = `SELECT o.*, p.name AS product_name, COALESCE(t.name, o.customer_data->>'mesa') AS table_name,
       a.receipt_id, (a.receipt_id IS NOT NULL) AS has_receipt
     FROM orders o
     JOIN products p ON p.id = o.product_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     LEFT JOIN order_receipt_alerts a ON a.order_id = o.id
     WHERE o.business_id = $1`;
const orderSort = "ORDER BY o.created_at DESC, o.id DESC";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function recentTableOrders(businessId: string) {
  return query<{ id: string; table_name: string; is_round: boolean }>(
    `SELECT id, table_name, is_round FROM (
       SELECT o.id, t.name AS table_name, o.created_at, FALSE AS is_round
       FROM orders o JOIN restaurant_tables t ON t.id = o.restaurant_table_id
       WHERE o.business_id = $1 AND NOT o.is_table_bill
       UNION ALL
       SELECT r.id, t.name, r.created_at, TRUE
       FROM table_bill_rounds r JOIN restaurant_tables t ON t.id = r.table_id
       WHERE t.business_id = $1
     ) events ORDER BY created_at DESC, id DESC LIMIT 100`,
    [businessId],
  );
}

async function readOrderPanelAlerts(businessId: string) {
  const { rows: [row] } = await query<OrderPanelAlert & { pending_count: number }>(
    `SELECT o.id, COALESCE(t.name, o.customer_data->>'mesa') AS table_name, o.total, COALESCE(o.currency, b.currency, 'COP') AS currency, o.is_table_bill,
       COUNT(*) OVER ()::int AS pending_count
     FROM orders o JOIN businesses b ON b.id = o.business_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     WHERE o.business_id = $1 AND o.panel_alert_at IS NOT NULL AND o.panel_reviewed_at IS NULL AND o.status <> 'cancelled'
     ORDER BY o.panel_alert_at DESC, o.id DESC LIMIT 1`,
    [businessId],
  );
  if (!row) return { count: 0, latest: null };
  const { pending_count, ...latest } = row;
  return { count: pending_count, latest };
}

async function readAttentionOrders(businessId: string, page: number, group: OrderAttentionGroup) {
  const [result, recentTables, orderAlerts] = await Promise.all([
    query<{
      page: number; pages: number; total_count: number; overall_count: number; id: string | null;
      attention_count: number; payments_count: number; kitchen_count: number; service_count: number;
      as_of: Date;
    }>(
      `WITH next_actions AS (
         SELECT o.id, COALESCE(o.status_updated_at, o.created_at) AS attention_since,
           CASE
             WHEN o.status = 'pending' AND o.paid_at IS NULL AND o.payment_method IS DISTINCT FROM 'wompi'
               AND (o.payment_method = 'transfer' OR a.receipt_id IS NOT NULL) THEN 'verify_payment'
             WHEN o.type <> 'fisico' THEN NULL
             WHEN o.status = 'paid' OR (o.status = 'pending' AND o.payment_method IS DISTINCT FROM 'wompi'
               AND (o.payment_method = 'cash' OR o.restaurant_table_id IS NOT NULL)) THEN 'prepare'
             WHEN o.status = 'preparing' THEN 'ready'
             WHEN o.status = 'ready' AND COALESCE(o.fulfillment_mode, 'delivery') = 'delivery' THEN 'dispatch'
             WHEN o.status = 'delivered' AND o.paid_at IS NULL
               AND (o.payment_method = 'cash' OR o.restaurant_table_id IS NOT NULL) THEN 'collect'
             WHEN o.status = 'ready' AND o.fulfillment_mode = 'pickup' AND o.payment_method = 'cash' AND o.paid_at IS NULL THEN 'collect'
             WHEN (o.status = 'ready' AND o.fulfillment_mode IN ('dine_in', 'pickup'))
               OR (o.status IN ('on_the_way', 'shipped') AND COALESCE(o.fulfillment_mode, 'delivery') = 'delivery') THEN 'complete'
           END AS next_action
         FROM orders o LEFT JOIN order_receipt_alerts a ON a.order_id = o.id
         WHERE o.business_id = $1 AND o.status <> 'cancelled' AND NOT o.is_table_bill
       ), actionable AS MATERIALIZED (
         SELECT *, CASE
           WHEN next_action IN ('verify_payment', 'collect') THEN 'payments'
           WHEN next_action IN ('prepare', 'ready') THEN 'kitchen'
           ELSE 'service'
         END AS attention_group FROM next_actions WHERE next_action IS NOT NULL
       ), counts AS (
         SELECT COUNT(*)::int AS attention_count,
           COUNT(*) FILTER (WHERE attention_group = 'payments')::int AS payments_count,
           COUNT(*) FILTER (WHERE attention_group = 'kitchen')::int AS kitchen_count,
           COUNT(*) FILTER (WHERE attention_group = 'service')::int AS service_count,
           COUNT(*) FILTER (WHERE $4 = 'all' OR attention_group = $4)::int AS total_count,
           (SELECT COUNT(*)::int FROM orders WHERE business_id = $1) AS overall_count
         FROM actionable
       ), pages AS (
         SELECT counts.*, GREATEST(1, CEIL(total_count::numeric / $3::int)::int) AS pages FROM counts
       ), paging AS (
         SELECT pages.*, LEAST($2::int, pages) AS page, NOW() AS as_of FROM pages
       )
       SELECT paging.*, entry.*
       FROM paging LEFT JOIN LATERAL (
         SELECT details.*, selected.next_action, selected.attention_since
         FROM (
           SELECT id, next_action, attention_since FROM actionable WHERE $4 = 'all' OR attention_group = $4
           ORDER BY attention_since ASC, id ASC LIMIT $3 OFFSET ((paging.page - 1) * $3)
         ) selected JOIN (${orderFields}) details ON details.id = selected.id
       ) AS entry ON TRUE
       ORDER BY entry.attention_since ASC, entry.id ASC`,
      [businessId, page, ordersPerPage, group],
    ),
    recentTableOrders(businessId),
    readOrderPanelAlerts(businessId),
  ]);

  const first = result.rows[0];
  const metadata = new Set(["page", "pages", "total_count", "overall_count", "attention_count", "payments_count", "kitchen_count", "service_count", "as_of"]);
  const orders = result.rows.filter(({ id }) => id).map((row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => !metadata.has(key))),
  );
  return NextResponse.json({
    orders,
    pagination: { page: first.page, pages: first.pages, total: first.total_count, perPage: ordersPerPage },
    overallTotal: first.overall_count,
    attention: {
      counts: { all: first.attention_count, payments: first.payments_count, kitchen: first.kitchen_count, service: first.service_count },
      asOf: first.as_of,
    },
    recentTables: recentTables.rows,
    orderAlerts,
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const requested = searchParams.get("page");
  const selected = Number(requested);
  const page = Number.isSafeInteger(selected) && selected > 0 ? Math.min(selected, 2147483647) : 1;
  if (searchParams.get("view") === "attention") {
    const group = searchParams.get("group") ?? "all";
    const selectedGroup = orderAttentionGroups.find(([value]) => value === group)?.[0];
    if (!selectedGroup) return NextResponse.json({ error: "Grupo de pedidos inválido." }, { status: 400 });
    return readAttentionOrders(ctx.business.id, page, selectedGroup);
  }

  const filters = readOrderListFilters(searchParams);
  if (!filters) return NextResponse.json({ error: "Revisa el texto, las fechas y los filtros de pedidos." }, { status: 400 });
  const filtered = Object.values(filters).some(Boolean);
  if (requested === null && !filtered) {
    const res = await query(`${orderFields} ${orderSort} LIMIT 100`, [ctx.business.id]);
    return NextResponse.json({ orders: res.rows });
  }

  const [result, recentTables, orderAlerts] = await Promise.all([
    query<{ page: number; pages: number; total_count: number; overall_count: number; id: string | null }>(
      `WITH matching AS MATERIALIZED (
         SELECT o.id FROM orders o JOIN products p ON p.id = o.product_id
         LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
         WHERE o.business_id = $1
           AND ($4 = '' OR strpos(lower(concat_ws(' ', o.id::text, o.customer_phone, o.customer_data->>'nombre',
             o.customer_data->>'correo', o.customer_data->>'direccion', COALESCE(t.name, o.customer_data->>'mesa'), p.name,
             jsonb_path_query_array(o.items, '$[*].name')::text)), lower($4)) > 0)
           AND ($5::date IS NULL OR o.created_at >= ($5::date::timestamp AT TIME ZONE 'America/Bogota'))
           AND ($6::date IS NULL OR o.created_at < (($6::date + 1)::timestamp AT TIME ZONE 'America/Bogota'))
           AND ($7 = '' OR o.status = $7)
           AND ($8 = '' OR o.payment_method = $8 OR o.transfer_provider = $8
             OR ($8 = 'unset' AND o.payment_method IS NULL))
           AND ($9 = '' OR ($9 = 'digital' AND o.type = 'digital')
             OR (o.type = 'fisico' AND COALESCE(o.fulfillment_mode, 'delivery') = $9))
       ), counts AS (
         SELECT COUNT(*)::int AS total_count,
           CASE WHEN $10::boolean THEN (SELECT COUNT(*)::int FROM orders WHERE business_id = $1) ELSE COUNT(*)::int END AS overall_count
         FROM matching
       ), pages AS (
         SELECT counts.*, GREATEST(1, CEIL(total_count::numeric / $3::int)::int) AS pages FROM counts
       ), paging AS (
         SELECT pages.*, LEAST($2::int, pages) AS page FROM pages
       )
       SELECT paging.*, entry.*
       FROM paging LEFT JOIN LATERAL (
         ${orderFields} AND o.id IN (SELECT id FROM matching)
         ${orderSort} LIMIT $3 OFFSET ((paging.page - 1) * $3)
       ) AS entry ON TRUE
       ORDER BY entry.created_at DESC, entry.id DESC`,
      [ctx.business.id, page, ordersPerPage, filters.search, filters.from || null, filters.to || null,
        filters.status, filters.payment, filters.mode, filtered],
    ),
    recentTableOrders(ctx.business.id),
    readOrderPanelAlerts(ctx.business.id),
  ]);
  const first = result.rows[0];
  const orders = result.rows.flatMap(({ page: rowPage, pages, total_count, overall_count, ...order }) => {
    void rowPage;
    void pages;
    void total_count;
    void overall_count;
    return order.id ? [order] : [];
  });

  return NextResponse.json({
    orders,
    pagination: { page: first.page, pages: first.pages, total: first.total_count, perPage: ordersPerPage },
    overallTotal: first.overall_count,
    recentTables: recentTables.rows,
    orderAlerts,
  });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const orderId = String(body.orderId || "");
  if (body.action === "review") {
    if (!uuid.test(orderId)) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
    const result = await query(
      `UPDATE orders SET panel_reviewed_at = COALESCE(panel_reviewed_at, NOW())
       WHERE id = $1 AND business_id = $2 AND panel_alert_at IS NOT NULL`,
      [orderId, ctx.business.id],
    );
    return result.rowCount
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Aviso de pedido no encontrado." }, { status: 404 });
  }
  const status = String(body.status || "");
  const expectedStatus: unknown = body.expectedStatus ?? null;
  if (!uuid.test(orderId) || !status || (expectedStatus !== null && typeof expectedStatus !== "string")) return NextResponse.json({ error: "Datos del pedido inválidos." }, { status: 400 });

  const ownRes = await query<{
    id: string;
    session_id: string;
    customer_phone: string;
    status: string;
    type: "digital" | "fisico";
    fulfillment_mode: OrderFulfillment | null;
    restaurant_table_id: string | null;
    is_table_bill: boolean;
  }>(
    "SELECT id, session_id, customer_phone, status, type, fulfillment_mode, restaurant_table_id, is_table_bill FROM orders WHERE id = $1 AND business_id = $2",
    [orderId, ctx.business.id]
  );
  if (ownRes.rowCount === 0) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const ord = ownRes.rows[0];
  if (ord.is_table_bill) return NextResponse.json({ error: "Gestiona las tandas y los cobros en Comandas." }, { status: 409 });
  if (expectedStatus !== null && ord.status !== expectedStatus) {
    return NextResponse.json({ error: "El pedido ya cambió. Revisa el paso actualizado." }, { status: 409 });
  }
  const local = isLocalFulfillment(ord.fulfillment_mode);
  const pickup = ord.fulfillment_mode === "pickup";
  const driverId: unknown = body.driverId ?? null;
  if (driverId !== null && (typeof driverId !== "string" || !uuid.test(driverId) ||
    status !== "on_the_way" || local || ord.type !== "fisico")) {
    return NextResponse.json({ error: "Solo puedes asignar un domiciliario a un pedido a domicilio." }, { status: 400 });
  }

  const webOrder = isStorefrontPhone(ord.customer_phone);
  const waConfig = buildWhatsAppConfig(ctx.business, webOrder);

  if (status === "paid") {
    const simulated = Boolean(waConfig.dryRun);
    const result = await fulfillOrderPaid(orderId, simulated, undefined, { reviewPanel: true });
    return NextResponse.json({ simulated, ...result, webOrder });
  }

  if (status === "cancelled" && ord.restaurant_table_id) {
    const cancelled = await withTransaction(async (client) => {
      const { rows: [order] } = await client.query<{ items: OrderItem[] }>(
        `UPDATE orders SET status = 'cancelled', status_updated_at = NOW(),
           panel_reviewed_at = CASE WHEN panel_alert_at IS NOT NULL THEN COALESCE(panel_reviewed_at, NOW()) ELSE panel_reviewed_at END
         WHERE id = $1 AND restaurant_table_id IS NOT NULL AND status = 'pending' AND paid_at IS NULL
         RETURNING items`,
        [orderId]
      );
      if (!order) return false;
      await client.query("DELETE FROM order_ready_push_subscriptions WHERE order_id = $1", [orderId]);
      await restoreReservedTableStock(client, ctx.business.id, order.items);
      return true;
    });
    return cancelled
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Solo puedes cancelar un pedido de mesa pendiente y sin cobrar." }, { status: 409 });
  }

  if (["pending", "preparing", "ready", "on_the_way", "shipped", "delivered", "cancelled"].includes(status)) {
    const driverName = body.driverName !== undefined ? String(body.driverName).trim() || null : null;
    const driverPhone =
      body.driverPhone !== undefined ? String(body.driverPhone).trim() || null : null;

    const { rows: [updated] } = await query<{ driver_name: string | null; driver_phone: string | null }>(
      `WITH selected_driver AS (
         SELECT name, phone FROM delivery_drivers WHERE id = $5 AND business_id = $6 AND active FOR SHARE
       )
       UPDATE orders
       SET status = $2,
           status_updated_at = NOW(),
           panel_reviewed_at = CASE WHEN panel_alert_at IS NOT NULL THEN COALESCE(panel_reviewed_at, NOW()) ELSE panel_reviewed_at END,
           delivery_driver_id = COALESCE($5, delivery_driver_id),
           driver_name = COALESCE((SELECT name FROM selected_driver), $3, driver_name),
           driver_phone = COALESCE((SELECT phone FROM selected_driver), $4, driver_phone)
       WHERE id = $1 AND business_id = $6
         AND status <> 'cancelled'
         AND ($7::text IS NULL OR status = $7)
         AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM selected_driver))
         AND ($2 <> 'on_the_way' OR status IN ('pending', 'paid', 'preparing', 'ready') OR (
           $5::uuid IS NOT NULL AND status IN ('on_the_way', 'shipped') AND delivery_driver_id IS DISTINCT FROM $5
         ))
         AND CASE
         WHEN $2 = 'ready' THEN type = 'fisico' AND status = 'preparing'
         WHEN fulfillment_mode IN ('dine_in', 'pickup') THEN CASE $2
           WHEN 'preparing' THEN status = 'paid' OR (status = 'pending' AND (payment_method = 'cash' OR restaurant_table_id IS NOT NULL))
           WHEN 'delivered' THEN status = 'ready'
           WHEN 'cancelled' THEN status NOT IN ('delivered', 'cancelled')
           ELSE FALSE
         END
         ELSE (
           $2 NOT IN ('preparing', 'on_the_way', 'shipped', 'delivered') OR status <> 'pending'
           OR payment_method IS NULL OR payment_method = 'cash'
         )
       END RETURNING driver_name, driver_phone`,
      [orderId, status, local ? null : driverName, local ? null : driverPhone, driverId, ctx.business.id, expectedStatus]
    );
    if (!updated) {
      const error = expectedStatus !== null ? "El pedido cambió o el domiciliario ya no está disponible. Revisa el paso actualizado."
        : local || status === "ready"
        ? "Este cambio no está disponible para el estado o la modalidad del pedido."
        : status === "on_the_way" ? "Revisa el estado del pedido y que el domiciliario elegido siga activo."
          : "Confirma el pago antes de avanzar el pedido.";
      return NextResponse.json({ error }, { status: 409 });
    }

    const shortId = orderId.slice(0, 8).toUpperCase();
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    const trackLine =
      ord.type === "fisico" && (local || ctx.business.delivery_tracking_enabled !== false)
        ? `\n\n📍 Sigue tu pedido en vivo:\n${appBase}/pedido/${orderId}`
        : "";

    let notifyMsg = "";
    if (status === "preparing") {
      const nextUpdate = pickup ? "Te avisamos cuando puedas pasar a recogerlo."
        : local ? "Te avisamos cuando esté listo en el local." : "Te avisamos apenas salga el domiciliario.";
      notifyMsg = `🍳 *Pedido #${shortId} en preparación*\nEn *${ctx.business.name}* ya estamos preparando tu pedido. ${nextUpdate}${trackLine}`;
    } else if (status === "ready") {
      notifyMsg = pickup
        ? `📦 *¡Tu pedido #${shortId} está listo para recoger!*\nPuedes pasar por *${ctx.business.name}*.${ctx.business.store_address ? `\n📍 ${ctx.business.store_address}` : ""}${trackLine}`
        : local ? `🍽️ *¡Tu pedido #${shortId} está listo en el local!*\nEstá listo para servir en *${ctx.business.name}*.${trackLine}`
          : `📦 *Tu pedido #${shortId} está listo para despacho.*\nTe avisaremos cuando salga el domiciliario.${trackLine}`;
    } else if (status === "on_the_way" || status === "shipped") {
      const driverPart = updated.driver_name
        ? `\nDomiciliario: *${updated.driver_name}*${updated.driver_phone ? ` (${updated.driver_phone})` : ""}`
        : "";
      const routeUpdate = driverId && (ord.status === "on_the_way" || ord.status === "shipped")
        ? "Cambiamos el domiciliario de tu pedido."
        : `Salió de *${ctx.business.name}* hacia tu dirección.`;
      notifyMsg = `🛵 *¡Tu pedido #${shortId} va en camino!*\n${routeUpdate}${driverPart}${trackLine}`;
    } else if (status === "delivered") {
      const delivered = orderCompletedLabel(ord.fulfillment_mode).toLowerCase();
      notifyMsg = `✅ *¡Pedido #${shortId} ${delivered}!*\nGracias por pedir en *${ctx.business.name}*. ¡Que lo disfrutes!`;
    }

    if (status === "ready") {
      after(async () => {
        await notifyOrderReady(ord.id, ord.fulfillment_mode)
          .catch(() => console.error("[Aviso de pedido listo] No se pudo enviar el aviso"));
      });
      const message = await query<{ id: string }>(
        `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content)
         VALUES ($1, $2, 'outbound', 'bot', 'text', $3) RETURNING id`,
        [ctx.business.id, ord.session_id, notifyMsg],
      ).catch(() => {
        console.error("[Aviso de pedido listo] No se pudo registrar el mensaje del pedido");
        return null;
      });
      if (!waConfig.dryRun) after(async () => {
        const sent = await sendWhatsAppText(waConfig, ord.customer_phone, notifyMsg);
        if (sent.waMessageId && message?.rows[0]) {
          await query("UPDATE messages SET wa_message_id = $2 WHERE id = $1", [message.rows[0].id, sent.waMessageId]);
        }
      });
    } else if (notifyMsg) {
      const sent = await sendWhatsAppText(waConfig, ord.customer_phone, notifyMsg);
      await query(
        `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
         VALUES ($1, $2, 'outbound', 'bot', 'text', $3, $4)`,
        [ctx.business.id, ord.session_id, notifyMsg, sent.waMessageId || null]
      );
    }
    if (status === "cancelled") after(async () => {
      await query("DELETE FROM order_ready_push_subscriptions WHERE order_id = $1", [ord.id]);
    });

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Estado inválido" }, { status: 400 });
}
