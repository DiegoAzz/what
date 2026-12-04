import { after, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { customerCancellationAllowed, customerCancellationDeadline, customerOwnsTrackedOrder } from "@/lib/order-customer-cancellation";
import type { OrderItem } from "@/lib/order-items";
import type { OrderFulfillment } from "@/lib/order-fulfillment";
import { orderTrackingIdPattern } from "@/lib/order-ready";
import { orderWompiCheckoutUrl } from "@/lib/wompi";
import type { PaymentMethod, TransferProvider } from "@/lib/payment-methods";
import { markTableBillRequested, readPublicTableBill, tableBillParticipant } from "@/lib/table-bills-server";
import { notifyOrderCreated } from "@/lib/panel-push";

const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!orderTrackingIdPattern.test(id)) {
    return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  }

  const res = await query<{
    id: string;
    business_id: string;
    business_slug: string;
    customer_phone: string;
    table_request_id: string | null;
    restaurant_table_id: string | null;
    is_table_bill: boolean;
    bill_requested_at: string | null;
    customer_cancel_until: string | null;
    status: string;
    type: string;
    fulfillment_mode: OrderFulfillment | null;
    table_name: string | null;
    subtotal: string;
    shipping: string;
    total: string;
    payment_method: PaymentMethod | null;
    transfer_provider: TransferProvider | null;
    payment_ref: string | null;
    paid_at: string | null;
    customer_data: Record<string, string>;
    driver_name: string | null;
    driver_phone: string | null;
    created_at: string;
    status_updated_at: string;
    product_name: string;
    items: OrderItem[];
    business_name: string;
    currency: string;
    store_lat: number | null;
    store_lng: number | null;
    store_address: string | null;
    wompi_enabled: boolean;
    wompi_public_key: string | null;
    wompi_integrity_secret: string | null;
    wompi_events_secret: string | null;
  }>(
    `SELECT o.id, o.status, o.type, o.fulfillment_mode, COALESCE(t.name, o.customer_data->>'mesa') AS table_name,
            o.subtotal, o.shipping, o.total, o.customer_data,
            o.business_id, b.slug AS business_slug, o.customer_phone, o.table_request_id, o.restaurant_table_id, o.is_table_bill, o.bill_requested_at,
            CASE WHEN ${customerCancellationAllowed} THEN ${customerCancellationDeadline} END AS customer_cancel_until,
            o.payment_method, o.transfer_provider, o.payment_ref, o.paid_at,
            o.driver_name, o.driver_phone, o.created_at, o.status_updated_at,
            p.name AS product_name, o.items,
            b.name AS business_name, b.currency, b.store_lat, b.store_lng, b.store_address,
            b.wompi_enabled, b.wompi_public_key, b.wompi_integrity_secret, b.wompi_events_secret
     FROM orders o
     JOIN products p ON p.id = o.product_id
     JOIN businesses b ON b.id = o.business_id
     LEFT JOIN restaurant_tables t ON t.id = o.restaurant_table_id
     WHERE o.id = $1 AND (b.demo_profile IS NULL OR (b.subscription_status = 'trial' AND b.expires_at > NOW()))
     LIMIT 1`,
    [id]
  );

  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  const r = res.rows[0];
  const participant = r.is_table_bill ? await tableBillParticipant(r.id, r.business_id) : null;
  const bill = r.is_table_bill ? await readPublicTableBill(r.id, participant) : null;
  const ownedPhysicalOrder = !r.is_table_bill && r.type === "fisico" && await customerOwnsTrackedOrder(r);
  const billOpen = !r.paid_at && r.status !== "cancelled";
  const tableMenu = `/mesa/${r.restaurant_table_id}`;
  const addHref = `${tableMenu}?comanda=${r.id}`;
  const fullName = (r.customer_data?.nombre || "Cliente").trim();
  const firstName = fullName.split(/\s+/)[0] || "Cliente";

  const wompiCheckoutUrl = r.status === "pending" && !r.paid_at &&
    r.payment_ref === `ORD_${r.id}` && (r.payment_method === null || r.payment_method === "wompi")
    ? orderWompiCheckoutUrl(r, r.id, Number(r.total))
    : null;

  return NextResponse.json({
    order: {
      id: r.id,
      shortId: r.id.slice(0, 8).toUpperCase(),
      businessName: r.business_name,
      currency: r.currency || "COP",
      productName: r.product_name,
      items: r.items,
      subtotal: Number(r.subtotal),
      shipping: Number(r.shipping),
      total: Number(r.total),
      status: r.status,
      fulfillmentMode: r.type === "fisico" ? r.fulfillment_mode ?? "delivery" : null,
      tableName: r.table_name,
      registeredTable: Boolean(r.restaurant_table_id),
      paymentMethod: r.payment_method,
      transferProvider: r.transfer_provider,
      paidAt: r.paid_at,
      driverName: r.driver_name,
      driverPhone: r.driver_phone,
      customerFirstName: r.is_table_bill ? "Cliente" : firstName,
      ciudad: r.customer_data?.ciudad || "",
      direccion: r.customer_data?.direccion || "",
      distanceKm: r.customer_data?.distance_km || null,
      durationMin: r.customer_data?.duration_min || null,
      customerLat: r.customer_data?.customer_lat ? Number(r.customer_data.customer_lat) : null,
      customerLng: r.customer_data?.customer_lng ? Number(r.customer_data.customer_lng) : null,
      storeLat: r.store_lat,
      storeLng: r.store_lng,
      storeAddress: r.store_address || "",
      createdAt: r.created_at,
      statusUpdatedAt: r.status_updated_at,
      wompiCheckoutUrl,
      tableBill: bill ? {
        open: billOpen, requested: Boolean(r.bill_requested_at), canRequest: Boolean(participant),
        paidCents: bill.paidCents, addHref: billOpen ? addHref : `${tableMenu}?nueva=1`,
      } : null,
      correction: bill?.correctionId && billOpen ? {
        roundId: bill.correctionId, until: bill.correctionUntil, reorderHref: addHref,
      } : ownedPhysicalOrder ? {
        until: r.customer_cancel_until,
        reorderHref: r.table_request_id && r.restaurant_table_id ? `/mesa/${r.restaurant_table_id}` : `/tienda/${encodeURIComponent(r.business_slug)}`,
      } : null,
    },
  }, privateResponse);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!orderTrackingIdPattern.test(id) || !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400, ...privateResponse });
  }
  const body = await request.json().catch(() => null);
  if (body?.action !== "requestBill") return NextResponse.json({ error: "Solicitud inválida." }, { status: 400, ...privateResponse });
  const { rows: [owner] } = await query<{ business_id: string; paid_at: string | null; status: string }>(
    `SELECT o.business_id, o.paid_at, o.status FROM orders o JOIN businesses b ON b.id = o.business_id
     WHERE o.id = $1 AND o.is_table_bill AND (b.demo_profile IS NULL OR (b.subscription_status = 'trial' AND b.expires_at > NOW()))`, [id],
  );
  if (!owner || !await tableBillParticipant(id, owner.business_id)) {
    return NextResponse.json({ error: "Comanda no disponible para esta sesión." }, { status: 404, ...privateResponse });
  }
  if (owner.paid_at || owner.status === "cancelled") {
    return NextResponse.json({ error: "La comanda ya está cerrada." }, { status: 409, ...privateResponse });
  }
  const notice = await markTableBillRequested(owner.business_id, id);
  if (notice && !notice.demo_profile) after(async () => {
    await notifyOrderCreated(owner.business_id, id, notice.table_name, "request").catch(() => undefined);
  });
  return NextResponse.json({ ok: true }, privateResponse);
}
