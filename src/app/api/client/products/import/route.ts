import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { withTransaction } from "@/lib/db";
import { maxProductImportBytes, parseProductImport, type ProductImportReport } from "@/lib/product-import";
import { requireClientBusiness } from "@/lib/tenant";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function readImportBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Selecciona un archivo Excel.");

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxProductImportBytes) throw new Error("El contenido del archivo supera 1 MB.");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as { preview?: unknown; rows?: unknown; updateAvailability?: unknown } | null;
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (size > maxProductImportBytes) throw error;
    throw new Error("No se pudo leer el contenido del archivo.");
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId");
  if (!businessId || !uuid.test(businessId)) {
    return NextResponse.json({ error: "Selecciona un negocio válido." }, { status: 400 });
  }

  const ctx = await requireClientBusiness(businessId);
  if (!ctx || ctx.business.id !== businessId) {
    return NextResponse.json({ error: "No tienes acceso a este negocio." }, { status: 403 });
  }
  if (!ctx.business.enable_physical) {
    return NextResponse.json({ error: "El negocio no tiene habilitados los productos físicos." }, { status: 403 });
  }

  let parsed: ReturnType<typeof parseProductImport>;
  let preview: boolean;
  let updateAvailability: boolean;
  try {
    const body = await readImportBody(request);
    if (typeof body?.preview !== "boolean") throw new Error("Selecciona si quieres revisar o importar el archivo.");
    preview = body.preview;
    updateAvailability = body.updateAvailability === true;
    parsed = parseProductImport(body.rows, ctx.business.currency ?? "COP");
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Archivo inválido." }, { status: 400 });
  }

  const report = await withTransaction(async (client): Promise<ProductImportReport | null> => {
    if (!preview) {
      // Serializa las cargas de este negocio con el importador de demos y las nuevas altas con clave foránea.
      const locked = await client.query("SELECT id FROM businesses WHERE id = $1 AND enable_physical FOR UPDATE", [businessId]);
      if (!locked.rowCount) return null;
    }

    type ExistingProduct = { id: string; name: string; type: string; track_stock: boolean };
    const existing = await client.query<ExistingProduct>("SELECT id, name, type, track_stock FROM products WHERE business_id = $1", [businessId]);
    const byName = new Map<string, ExistingProduct | null>();
    for (const product of existing.rows) {
      const name = product.name.trim().replace(/\s+/g, " ").toLowerCase();
      byName.set(name, byName.has(name) ? null : product);
    }
    const ready = parsed.products.filter(product => !byName.has(product.name.toLowerCase()));
    const updates = updateAvailability ? parsed.products.flatMap(({ name, trackStock }) => {
      const current = byName.get(name.toLowerCase());
      return current?.type === "fisico" && trackStock !== null && current.track_stock !== trackStock
        ? [{ id: current.id, trackStock }] : [];
    }) : [];
    let added = 0;
    let updated = 0;
    if (!preview && !parsed.errors.length && ready.length > 0) {
      const batch = ready.map((product, position) => ({
        ...product,
        position,
        options: product.options.map(option => ({ ...option, id: randomUUID() })),
      }));
      const result = await client.query(
        `INSERT INTO products (business_id, name, type, price, stock, short_desc, long_desc, menu_category, order_options, created_at, track_stock)
         SELECT $1, data.name, 'fisico', data.price, data.stock, data."shortDescription", data.description,
                data.category, data.options, now() + data.position * interval '1 microsecond', COALESCE(data."trackStock", TRUE)
         FROM jsonb_to_recordset($2::jsonb) AS data(name text, price numeric, stock integer,
                "shortDescription" text, description text, category text, options jsonb, position integer, "trackStock" boolean)`,
        [businessId, JSON.stringify(batch)],
      );
      added = result.rowCount ?? 0;
    }
    if (!preview && !parsed.errors.length && updates.length > 0) {
      const result = await client.query(
        `UPDATE products p SET track_stock = data."trackStock"
         FROM jsonb_to_recordset($2::jsonb) AS data(id uuid, "trackStock" boolean)
         WHERE p.business_id = $1 AND p.id = data.id AND p.type = 'fisico'`,
        [businessId, JSON.stringify(updates)],
      );
      updated = result.rowCount ?? 0;
    }

    return {
      ready: ready.length,
      added,
      updates: updates.length,
      updated,
      duplicates: parsed.duplicates + parsed.products.length - ready.length - updates.length,
      pending: parsed.pending,
      errors: parsed.errors,
      examples: ready.slice(0, 8).map(({ name, price, stock, trackStock }) => ({ name, price, stock, trackStock })),
    };
  });

  if (!report) return NextResponse.json({ error: "El negocio no tiene habilitados los productos físicos." }, { status: 403 });
  return NextResponse.json(report, { status: !preview && report.errors.length ? 400 : preview ? 200 : 201 });
}
