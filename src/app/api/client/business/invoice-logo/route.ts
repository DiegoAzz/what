import { NextResponse } from "next/server";
import sharp from "sharp";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";

const maxBytes = 5 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const supportedFormats = new Set(["jpeg", "png", "webp"]);

async function authorizedBusiness(request: Request) {
  const businessId = new URL(request.url).searchParams.get("businessId");
  if (!businessId || !uuid.test(businessId)) return null;
  const ctx = await requireClientBusiness(businessId);
  return ctx?.business.id === businessId ? businessId : null;
}

function forbidden() {
  return NextResponse.json({ error: "No autorizado" }, { status: 403 });
}

function tooLarge() {
  return NextResponse.json({ error: "El logo debe pesar hasta 5 MB." }, { status: 413 });
}

export async function GET(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  const { rows: [logo] } = await query<{ png: Buffer }>(
    "SELECT png FROM business_invoice_logos WHERE business_id = $1",
    [businessId]
  );
  return NextResponse.json({ logo: logo ? `data:image/png;base64,${logo.png.toString("base64")}` : null }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function PUT(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  if (Number(request.headers.get("content-length")) > maxBytes + 16 * 1024) return tooLarge();
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Selecciona una imagen para el logo." }, { status: 400 });
  }
  if (file.size > maxBytes) return tooLarge();

  let png: Buffer;
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 25_000_000 });
    const { format } = await image.metadata();
    if (!format || !supportedFormats.has(format)) {
      return NextResponse.json({ error: "Usa una imagen PNG, JPG o WebP." }, { status: 400 });
    }
    png = await image.autoOrient().resize(512, 512, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return NextResponse.json({ error: "No se pudo leer la imagen. Prueba con otro archivo PNG, JPG o WebP." }, { status: 400 });
  }
  await query(
    `INSERT INTO business_invoice_logos (business_id, png) VALUES ($1, $2)
     ON CONFLICT (business_id) DO UPDATE SET png = EXCLUDED.png`,
    [businessId, png]
  );
  return NextResponse.json({ logo: `data:image/png;base64,${png.toString("base64")}` });
}

export async function DELETE(request: Request) {
  const businessId = await authorizedBusiness(request);
  if (!businessId) return forbidden();
  await query("DELETE FROM business_invoice_logos WHERE business_id = $1", [businessId]);
  return NextResponse.json({ logo: null });
}
