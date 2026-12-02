import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { itemSubtotal, type OrderItem } from "@/lib/order-items";
import { notifyTableOrder } from "@/lib/panel-push";

type Context = { params: Promise<{ id: string }> };
type Table = { id: string; name: string; business_id: string; business_name: string; currency: string };
type Product = { id: string; name: string; price: string; stock: number };
type Selection = { productId: string; quantity: number; price: number };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const tableQuery = `
  SELECT t.id, t.name, b.id AS business_id, b.name AS business_name, b.currency
  FROM restaurant_tables t JOIN businesses b ON b.id = t.business_id
  WHERE t.id = $1 AND t.active AND b.enable_physical
    AND b.subscription_status IN ('active', 'trial') AND (b.expires_at IS NULL OR b.expires_at > NOW())`;
const menuProducts = `
  FROM products WHERE business_id = $1 AND type = 'fisico' AND active AND stock > 0`;
const privateResponse = { headers: { "Cache-Control": "no-store" } };

function unavailable() {
  return NextResponse.json({ error: "Esta mesa no está disponible para recibir pedidos." }, { status: 404 });
}

function isSelection(input: unknown): input is Selection {
  if (!input || typeof input !== "object") return false;
  const item = input as Partial<Selection>;
  return typeof item.productId === "string" && uuid.test(item.productId)
    && typeof item.quantity === "number" && Number.isInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 99
    && typeof item.price === "number" && Number.isSafeInteger(item.price) && item.price >= 0;
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!uuid.test(id)) return unavailable();
  const { rows: [table] } = await query<Table>(tableQuery, [id]);
  if (!table) return unavailable();
  const products = await query(
    `SELECT id, name, price, stock, short_desc, image_url, menu_category ${menuProducts} ORDER BY created_at, id`,
    [table.business_id]
  );
  return NextResponse.json({
    tableName: table.name, businessName: table.business_name, currency: table.currency, products: products.rows,
  }, privateResponse);
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!uuid.test(id)) return unavailable();
  if (Number(request.headers.get("content-length")) > 15000) {
    return NextResponse.json({ error: "El pedido es demasiado grande." }, { status: 413 });
  }
  const body = await request.json().catch(() => null);
  const requestId: unknown = body?.requestId;
  const requested: unknown = body?.items;
  if (typeof requestId !== "string" || !uuid.test(requestId) ||
      !Array.isArray(requested) || !requested.length || requested.length > 50 || !requested.every(isSelection) ||
      new Set(requested.map((item) => item.productId.toLowerCase())).size !== requested.length) {
    return NextResponse.json({ error: "Revisa la cantidad de los productos del pedido." }, { status: 400 });
  }
  const selections = new Map(requested.map((item) => [item.productId.toLowerCase(), item]));
  const result = await withTransaction(async (client) => {
    const { rows: [table] } = await client.query<Table>(`${tableQuery} FOR UPDATE OF t`, [id]);
    if (!table) return { kind: "unavailable" as const };
    const { rows: [existing] } = await client.query<{ id: string }>(
      "SELECT id FROM orders WHERE restaurant_table_id = $1 AND table_request_id = $2",
      [table.id, requestId]
    );
    if (existing) return { kind: "existing" as const, orderId: existing.id };
    if (body.currency !== undefined && body.currency !== (table.currency || "COP")) return { kind: "changed" as const };

    const { rows: products } = await client.query<Product>(
      `SELECT id, name, price, stock ${menuProducts} AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [table.business_id, [...selections.keys()]]
    );
    if (products.length !== selections.size || products.some((product) => {
      const item = selections.get(product.id)!;
      return product.stock < item.quantity || Math.round(Number(product.price) * 100) !== item.price;
    })) return { kind: "changed" as const };

    const items: OrderItem[] = products.map((product) => ({
      productId: product.id, name: product.name, unitPrice: Number(product.price), quantity: selections.get(product.id)!.quantity,
    }));
    const total = itemSubtotal(items);
    if (total > 9999999999.99) return { kind: "changed" as const };
    const phone = `web:table:${table.id}:${requestId.toLowerCase()}`;
    const { rows: [session] } = await client.query<{ id: string }>(
      `INSERT INTO sessions (business_id, phone, step) VALUES ($1, $2, 'ESPERANDO_PAGO') RETURNING id`,
      [table.business_id, phone]
    );
    const { rows: [order] } = await client.query<{ id: string }>(
      `INSERT INTO orders (business_id, session_id, product_id, customer_phone, type, subtotal, total,
                           items, fulfillment_mode, restaurant_table_id, table_request_id, currency)
       VALUES ($1, $2, $3, $4, 'fisico', $5, $5, $6, 'dine_in', $7, $8, $9)
       RETURNING id`,
      [table.business_id, session.id, items[0].productId, phone, total, JSON.stringify(items), table.id, requestId, table.currency || "COP"]
    );
    for (const item of items) {
      await client.query("UPDATE products SET stock = stock - $2 WHERE id = $1", [item.productId, item.quantity]);
    }
    return { kind: "created" as const, orderId: order.id, table };
  });

  if (result.kind === "unavailable") return unavailable();
  if (result.kind === "changed") {
    return NextResponse.json({ error: "Cambió el precio o la disponibilidad. Revisa el carrito actualizado y vuelve a enviarlo." }, { status: 409 });
  }
  if (result.kind === "created") {
    after(async () => {
      await notifyTableOrder(result.table.business_id, result.orderId, result.table.name)
        .catch(() => console.error("[Aviso de pedido en mesa] No se pudo enviar el aviso"));
    });
  }
  return NextResponse.json({ orderId: result.orderId }, { status: result.kind === "created" ? 201 : 200 });
}
