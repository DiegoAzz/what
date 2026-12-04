import { query, withTransaction } from "./db";
import { cartItemKey, resolveOrderItem, type CartItem, type OrderItem } from "./order-items";
import { invalidOrderObservations, parseOrderObservations } from "./order-observations";
import { maxOptionNameLength, orderableQuantity, readOptionIds, type ProductOption } from "./product-options";
import { activeTableQuery, tableIdPattern as uuid, type ActiveTable } from "./restaurant-table";
import { validDraftVersion, writeStaffDraft } from "./staff-table-draft-server";
import { appendTableBillRound, lockOpenTableBill } from "./table-bills-server";

type Product = { id: string; name: string; price: string; stock: number; track_stock: boolean; order_options: ProductOption[] };
type Selection = CartItem & { price: number; optionNames?: string[] };
export type StaffOrder = { id: string; name: string; businessId: string };
const menuProducts = `FROM products WHERE business_id = $1 AND type = 'fisico' AND active AND (NOT track_stock OR stock > 0)`;

export async function readTableMenu(tableId: string, businessId?: string) {
  const { rows: [table] } = await query<ActiveTable>(`${activeTableQuery} AND ($2::uuid IS NULL OR b.id = $2)`, [tableId, businessId ?? null]);
  if (!table) return null;
  const products = await query(
    `SELECT id, name, price, stock, track_stock, short_desc, image_url, menu_category, order_options ${menuProducts} ORDER BY created_at, id`,
    [table.business_id],
  );
  return { tableName: table.name, businessName: table.business_name, currency: table.currency, products: products.rows };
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

export async function submitTableMenuRound(tableId: string, request: Request, staff?: StaffOrder) {
  if (Number(request.headers.get("content-length")) > 40000) {
    return { kind: "invalid", status: 413, error: "El pedido es demasiado grande." } as const;
  }
  const body = await request.json().catch(() => null);
  const observations = parseOrderObservations(body?.observations);
  if (observations === undefined) return { kind: "invalid", status: 400, error: invalidOrderObservations } as const;
  const requestId: unknown = body?.requestId;
  const draftVersion: unknown = staff ? body?.draftVersion : undefined;
  const expectedBill: unknown = body?.tableBillId;
  const requested: unknown = body?.items;
  const selections = Array.isArray(requested) && requested.length <= 50 ? requested.map(readSelection) : [];
  if (typeof requestId !== "string" || !uuid.test(requestId) || (draftVersion !== undefined && !validDraftVersion(draftVersion)) ||
      (expectedBill !== undefined && (typeof expectedBill !== "string" || !uuid.test(expectedBill))) ||
      !selections.length || selections.some((item) => item === null)) {
    return { kind: "invalid", status: 400, error: "Revisa la cantidad de los productos del pedido." } as const;
  }
  const lines = selections.filter((item) => item !== null);
  if (new Set(lines.map(cartItemKey)).size !== lines.length) {
    return { kind: "invalid", status: 400, error: "Agrupa las unidades que tienen las mismas opciones." } as const;
  }
  const quantities = new Map<string, number>();
  for (const item of lines) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  const roundRequestId = requestId.toLowerCase();
  return withTransaction(async (client) => {
    const { rows: [table] } = await client.query<ActiveTable>(
      `${activeTableQuery} AND ($2::uuid IS NULL OR b.id = $2) FOR UPDATE OF t`, [tableId, staff?.businessId ?? null],
    );
    if (!table) return { kind: "unavailable" } as const;
    const { rows: [existing] } = await client.query<{ id: string; total: string; is_table_bill: boolean; owned: boolean }>(
      `SELECT o.id, o.total, o.is_table_bill,
              CASE WHEN r.id IS NULL THEN $3::uuid IS NULL
                   ELSE r.session_id IS NULL AND r.staff_user_id IS NOT DISTINCT FROM $3::uuid END AS owned
       FROM orders o LEFT JOIN table_bill_rounds r ON r.order_id = o.id AND r.request_id = $2
       WHERE o.restaurant_table_id = $1 AND (o.table_request_id = $2 OR r.id IS NOT NULL)`,
      [table.id, roundRequestId, staff?.id ?? null],
    );
    if (existing) return existing.owned ? {
      kind: "existing", orderId: existing.id, total: Number(existing.total), isBill: existing.is_table_bill, requestId: roundRequestId,
    } as const : { kind: "conflict" } as const;
    if (staff && typeof draftVersion === "number") {
      const newer = await client.query(
        `SELECT 1 FROM staff_table_drafts WHERE table_id = $1 AND user_id = $2
           AND (version > $3 OR (version = $3 AND payload IS NULL))`,
        [table.id, staff.id, draftVersion],
      );
      if (newer.rowCount) return { kind: "draft_changed" } as const;
    }
    const openBill = await lockOpenTableBill(client, table.id);
    if (expectedBill && openBill?.id !== expectedBill.toLowerCase()) return { kind: "closed" } as const;
    const currency = openBill?.currency ?? (table.currency || "COP");
    if (currency !== (table.currency || "COP") || (body.currency !== undefined && body.currency !== currency)) return { kind: "changed" } as const;

    const { rows: products } = await client.query<Product>(
      `SELECT id, name, price, stock, track_stock, order_options ${menuProducts} AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [table.business_id, [...quantities.keys()]],
    );
    if (products.length !== quantities.size || products.some((product) => orderableQuantity(product) < (quantities.get(product.id) ?? 0))) {
      return { kind: "changed" } as const;
    }
    const productsById = new Map(products.map((product) => [product.id, product]));
    const items: OrderItem[] = [];
    for (const selection of lines) {
      const product = productsById.get(selection.productId);
      const item = product && resolveOrderItem(product, selection);
      if (!product || !item || Math.round(item.unitPrice * 100) !== selection.price ||
        (selection.optionNames && selection.optionNames.some((name, index) => name !== item.options?.[index]?.name))) {
        return { kind: "changed" } as const;
      }
      items.push({ ...item, reservedStock: product.track_stock });
    }
    const round = await appendTableBillRound(client, openBill, {
      tableId: table.id, businessId: table.business_id, requestId: roundRequestId, currency, items,
      observations, notifyPanel: !table.demo_profile, staff,
    });
    if (round.kind !== "added") return { kind: "changed" } as const;
    if (staff && typeof draftVersion === "number") {
      await writeStaffDraft(client, table.id, staff.id, { version: draftVersion, draft: null }, true);
    }
    return { ...round, kind: "created", table, isBill: true, requestId: roundRequestId } as const;
  });
}
