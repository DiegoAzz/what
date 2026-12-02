import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import type { OrderItem } from "@/lib/order-items";
import { buildWompiCheckoutUrl } from "@/lib/wompi";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  }

  const res = await query<{
    id: string;
    status: string;
    type: string;
    subtotal: string;
    shipping: string;
    total: string;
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
  }>(
    `SELECT o.id, o.status, o.type, o.subtotal, o.shipping, o.total, o.customer_data,
            o.driver_name, o.driver_phone, o.created_at, o.status_updated_at,
            p.name AS product_name, o.items,
            b.name AS business_name, b.currency, b.store_lat, b.store_lng, b.store_address,
            b.wompi_enabled, b.wompi_public_key, b.wompi_integrity_secret
     FROM orders o
     JOIN products p ON p.id = o.product_id
     JOIN businesses b ON b.id = o.business_id
     WHERE o.id = $1
     LIMIT 1`,
    [id]
  );

  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  const r = res.rows[0];
  const fullName = (r.customer_data?.nombre || "Cliente").trim();
  const firstName = fullName.split(/\s+/)[0] || "Cliente";

  let wompiCheckoutUrl: string | null = null;
  if (
    r.status === "pending" &&
    r.wompi_enabled &&
    r.wompi_public_key &&
    r.wompi_integrity_secret
  ) {
    const appBase = (process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online").replace(
      /\/$/,
      ""
    );
    wompiCheckoutUrl = buildWompiCheckoutUrl({
      publicKey: r.wompi_public_key,
      integritySecret: r.wompi_integrity_secret,
      reference: `ORD_${r.id}`,
      amountInCents: Math.round(Number(r.total) * 100),
      currency: r.currency || "COP",
      redirectUrl: `${appBase}/pedido/${r.id}`,
    });
  }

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
      driverName: r.driver_name,
      driverPhone: r.driver_phone,
      customerFirstName: firstName,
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
    },
  });
}
