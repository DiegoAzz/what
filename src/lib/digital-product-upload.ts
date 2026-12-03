import path from "node:path";
import type { PoolClient } from "pg";
import { isDigitalDeliveryKind, legacyDigitalDeliveryKind, maxDigitalFileBytes, maxDigitalFileMB, maxLicenseLength } from "./digital-delivery";
import { readDigitalUrl, type DigitalDeliveryFields } from "./digital-delivery-server";

export async function readProductPayload(request: Request) {
  if (Number(request.headers.get("content-length")) > maxDigitalFileBytes + 1024 * 1024) return null;
  try {
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await request.formData();
      const body = JSON.parse(String(form.get("product") ?? ""));
      const file = form.get("deliveryFile");
      if (!body || typeof body !== "object" || !(file instanceof File)) return null;
      return { body, file };
    }
    const body = await request.json();
    return body && typeof body === "object" ? { body, file: null } : null;
  } catch {
    return null;
  }
}

type DigitalAssetUpload = { filename: string; mediaType: string; bytes: Buffer };
type DigitalProductInput = { fields: DigitalDeliveryFields; asset?: DigitalAssetUpload } | { error: string };

export async function readDigitalProductFields(body: Record<string, unknown>, file: File | null, previous?: DigitalDeliveryFields): Promise<DigitalProductInput> {
  const resolvedKind = body.delivery_kind ?? legacyDigitalDeliveryKind(typeof body.delivery_url === "string" ? body.delivery_url : null);
  if (!isDigitalDeliveryKind(resolvedKind)) return { error: "Elige un tipo de entrega digital válido." };
  const kind = resolvedKind;
  const base = { delivery_kind: kind, delivery_url: null, delivery_asset_id: null, delivery_license: null };
  if (file) {
    if (kind === "link" || kind === "license") return { error: "Este tipo de entrega se configura sin archivo." };
    if (!file.size || file.size > maxDigitalFileBytes) return { error: `Selecciona un archivo de hasta ${maxDigitalFileMB} MB.` };
    const filename = path.basename(file.name.replaceAll("\\", "/")).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 180) || "descarga";
    const ext = path.extname(filename).toLowerCase();
    const bytes = Buffer.from(await file.arrayBuffer());
    let mediaType = "application/octet-stream";
    if (kind === "pdf") {
      if (ext !== ".pdf" || bytes.toString("ascii", 0, 5) !== "%PDF-") return { error: "Selecciona un archivo PDF válido." };
      mediaType = "application/pdf";
    }
    if (kind === "video") {
      if (ext === ".mp4" && bytes.toString("ascii", 4, 8) === "ftyp") mediaType = "video/mp4";
      else if (ext === ".webm" && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) mediaType = "video/webm";
      else return { error: "Selecciona un video MP4 o WebM, o usa un enlace." };
    }
    return { fields: base, asset: { filename, mediaType, bytes } };
  }
  if (kind === "license") {
    const license = typeof body.delivery_license === "string" ? body.delivery_license.trim() : "";
    if (!license || license.length > maxLicenseLength) return { error: `Escribe un código de licencia de hasta ${maxLicenseLength} caracteres.` };
    return { fields: { ...base, delivery_license: license } };
  }
  if (body.keep_delivery_asset === true && kind !== "link" && previous?.delivery_kind === kind && previous.delivery_asset_id) {
    return { fields: { ...base, delivery_asset_id: previous.delivery_asset_id } };
  }
  const url = readDigitalUrl(body.delivery_url);
  if (!url) return { error: "Ingresa un enlace HTTP o HTTPS válido o selecciona el archivo de entrega." };
  return { fields: { ...base, delivery_url: url } };
}

export async function insertDigitalAsset(client: PoolClient, businessId: string, asset: DigitalAssetUpload) {
  const { rows: [saved] } = await client.query<{ id: string }>(
    "INSERT INTO digital_assets (business_id, filename, media_type, bytes) VALUES ($1, $2, $3, $4) RETURNING id",
    [businessId, asset.filename, asset.mediaType, asset.bytes],
  );
  return saved.id;
}

export async function removeUnusedDigitalAsset(client: PoolClient, assetId: string, businessId: string) {
  await client.query(
    `DELETE FROM digital_assets a WHERE a.id = $1 AND a.business_id = $2
     AND NOT EXISTS (SELECT 1 FROM products WHERE delivery_asset_id = a.id)
     AND NOT EXISTS (SELECT 1 FROM digital_order_deliveries WHERE asset_id = a.id)`,
    [assetId, businessId],
  );
}
