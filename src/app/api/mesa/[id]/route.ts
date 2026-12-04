import { after, NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { cartItemKey, resolveOrderItem, type CartItem, type OrderItem } from "@/lib/order-items";
import { tableOrderCancellationCookie, tableOrderCancellationCookieOptions } from "@/lib/order-customer-cancellation";
import { invalidOrderObservations, parseOrderObservations } from "@/lib/order-observations";
import { notifyOrderCreated } from "@/lib/panel-push";
import { maxOptionNameLength, orderableQuantity, readOptionIds, type ProductOption } from "@/lib/product-options";
import { activeTableQuery, tableIdPattern as uuid, type ActiveTable } from "@/lib/restaurant-table";
import { appendTableBillRound, lockOpenTableBill } from "@/lib/table-bills-server";

type Context = { params: Promise<{ id: string }> };
type Product = { id: string; name: string; price: string; stock: number; track_stock: boolean; order_options: ProductOption[] };
type Selection = CartItem & { price: number; optionNames?: string[] };

const menuProducts = `
  FROM products WHERE business_id = $1 AND type = 'fisico' AND active AND (NOT track_stock OR stock > 0)`;
const privateResponse = { headers: { "Cache-Control": "no-store" } };

function unavailable() {
  return NextResponse.json({ error: "Esta mesa no está disponible para recibir pedidos." }, { status: 404 });
}

function readSelection(input: unknown): Selection | null {
  if (!input || typeof input !== "object") return null;
  const item = input as Partial<Selection>;
  const optionIds = readOptionIds(item.optionIds);
  if (typeof item.productId !== "string" || !uuid.test(item.productId) ||
    typeof item.quantity !== "number" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
    typeof item.price !== "number" || !Number.isSafeInteger(item.price) || item.price < 0 || !optionIds) return null;
  if (item.optionNames !== undefined && (!Array.isArray(item.optionNames) || item.optionNames.length !== optionIds.length ||
    !item.optionNames.every((name) => typeof name === "string" && name.length <= maxOptionNameLength))) return null;
  return { productId: item.productId.toLowerCase(), quantity: item.quantity, price: item.price, optionIds, optionNames: item.optionNames };
}

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!uuid.test(id)) return unavailable();
  const { rows: [table] } = await query<ActiveTable>(activeTableQuery, [id]);
  if (!table) return unavailable();
  const products = await query(
    `SELECT id, name, price, stock, track_stock, short_desc, image_url, menu_category, order_options ${menuProducts} ORDER BY created_at, id`,
    [table.business_id]
  );
  return NextResponse.json({
    tableName: table.name, businessName: table.business_name, currency: table.currency, products: products.rows,
  }, privateResponse);
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!uuid.test(id)) return unavailable();
  if (Number(request.headers.get("content-length")) > 40000) {
    return NextResponse.json({ error: "El pedido es demasiado grande." }, { status: 413 });
  }
  const body = await request.json().catch(() => null);
  const observations = parseOrderObservations(body?.observations);
  if (observations === undefined) return NextResponse.json({ error: invalidOrderObservations }, { status: 400 });
  const requestId: unknown = body?.requestId;
  const expectedBill: unknown = body?.tableBillId;
  const requested: unknown = body?.items;
  const selections = Array.isArray(requested) && requested.length <= 50 ? requested.map(readSelection) : [];
  if (typeof requestId !== "string" || !uuid.test(requestId) ||
      (expectedBill !== undefined && (typeof expectedBill !== "string" || !uuid.test(expectedBill))) ||
      !selections.length || selections.some((item) => item === null)) {
    return NextResponse.json({ error: "Revisa la cantidad de los productos del pedido." }, { status: 400 });
  }
  const lines = selections.filter((item) => item !== null);
  if (new Set(lines.map(cartItemKey)).size !== lines.length) {
    return NextResponse.json({ error: "Agrupa las unidades que tienen las mismas opciones." }, { status: 400 });
  }
  const quantities = new Map<string, number>();
  for (const item of lines) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  const result = await withTransaction(async (client) => {
    const { rows: [table] } = await client.query<ActiveTable>(`${activeTableQuery} FOR UPDATE OF t`, [id]);
    if (!table) return { kind: "unavailable" as const };
    const { rows: [existing] } = await client.query<{ id: string; total: string; is_table_bill: boolean }>(
      `SELECT o.id, o.total, o.is_table_bill FROM orders o WHERE o.restaurant_table_id = $1 AND
       (o.table_request_id = $2 OR EXISTS (SELECT 1 FROM table_bill_rounds r WHERE r.order_id = o.id AND r.request_id = $2))`,
      [table.id, requestId]
    );
    if (existing) return { kind: "existing" as const, orderId: existing.id, total: Number(existing.total), isBill: existing.is_table_bill };
    const openBill = await lockOpenTableBill(client, table.id);
    if (expectedBill && openBill?.id !== expectedBill) return { kind: "closed" as const };
    const currency = openBill?.currency ?? (table.currency || "COP");
    if (currency !== (table.currency || "COP") || (body.currency !== undefined && body.currency !== currency)) return { kind: "changed" as const };

    const { rows: products } = await client.query<Product>(
      `SELECT id, name, price, stock, track_stock, order_options ${menuProducts} AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [table.business_id, [...quantities.keys()]]
    );
    if (products.length !== quantities.size || products.some((product) => orderableQuantity(product) < (quantities.get(product.id) ?? 0))) {
      return { kind: "changed" as const };
    }
    const productsById = new Map(products.map((product) => [product.id, product]));
    const items: OrderItem[] = [];
    for (const selection of lines) {
      const product = productsById.get(selection.productId);
      const item = product && resolveOrderItem(product, selection);
      if (!product || !item || Math.round(item.unitPrice * 100) !== selection.price ||
        (selection.optionNames && selection.optionNames.some((name, index) => name !== item.options?.[index]?.name))) {
        return { kind: "changed" as const };
      }
      items.push({ ...item, reservedStock: product.track_stock });
    }
    const round = await appendTableBillRound(client, openBill, {
      tableId: table.id, businessId: table.business_id, requestId: requestId.toLowerCase(), currency, items,
      observations, notifyPanel: !table.demo_profile,
    });
    if (round.kind !== "added") return { kind: "changed" as const };
    return { ...round, kind: "created" as const, table, isBill: true };
  });

  if (result.kind === "unavailable") return unavailable();
  if (result.kind === "closed") {
    return NextResponse.json({ code: "BILL_CLOSED", error: "La comanda ya se cerró. Revisa la cuenta antes de empezar otra." }, { status: 409 });
  }
  if (result.kind === "changed") {
    return NextResponse.json({ error: "Cambió el precio, las opciones o la disponibilidad. Revisa el carrito actualizado y vuelve a enviarlo." }, { status: 409 });
  }
  if (result.kind === "created" && !result.table.demo_profile) {
    after(async () => {
      await notifyOrderCreated(result.table.business_id, result.orderId, result.table.name, "round")
        .catch(() => console.error("[Aviso de pedido en mesa] No se pudo enviar el aviso"));
    });
  }
  const response = NextResponse.json({ orderId: result.orderId, total: result.total }, { status: result.kind === "created" ? 201 : 200 });
  const cookieOptions = tableOrderCancellationCookieOptions(result.orderId);
  response.cookies.set(tableOrderCancellationCookie(result.orderId), requestId.toLowerCase(),
    result.isBill ? { ...cookieOptions, maxAge: 12 * 60 * 60 } : cookieOptions);
  return response;
}
