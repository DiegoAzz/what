import type { PoolClient } from "pg";
import { legacyDigitalDeliveryKind, type DigitalAccess, type DigitalDeliveryKind } from "./digital-delivery";

export type DigitalDeliveryFields = {
  delivery_kind: DigitalDeliveryKind | null;
  delivery_url: string | null;
  delivery_asset_id: string | null;
  delivery_license: string | null;
};

export function readDigitalUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

export function productDigitalDelivery(product: DigitalDeliveryFields) {
  const url = readDigitalUrl(product.delivery_url);
  const kind = product.delivery_kind ?? legacyDigitalDeliveryKind(url);
  if (kind === "license") {
    return product.delivery_license ? { kind, url: null, assetId: null, license: product.delivery_license } : null;
  }
  return url || product.delivery_asset_id ? { kind, url, assetId: product.delivery_asset_id, license: null } : null;
}

export async function snapshotDigitalDelivery(client: PoolClient, orderId: string, delivery: NonNullable<ReturnType<typeof productDigitalDelivery>>) {
  const { rows: [access] } = await client.query<DigitalAccess>(
    `INSERT INTO digital_order_deliveries (order_id, kind, url, asset_id, license)
     VALUES ($1, $2, $3, $4, $5) RETURNING token, kind`,
    [orderId, delivery.kind, delivery.url, delivery.assetId, delivery.license],
  );
  return access;
}
