import { query } from "@/lib/db";
import type { DigitalDeliveryKind } from "@/lib/digital-delivery";
import { readDigitalUrl } from "@/lib/digital-delivery-server";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

function videoRange(header: string, length: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), length - 1) : length - 1;
  return start <= end && end < length ? { start, end } : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const notFound = () => new Response("Entrega no disponible.", { status: 404, headers: privateHeaders });
  const { token } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)) return notFound();
  const { rows: [delivery] } = await query<{
    kind: DigitalDeliveryKind; url: string | null; license: string | null;
    asset_id: string | null; filename: string | null; media_type: string | null; length: number | null;
  }>(
    `SELECT d.kind, d.url, d.license, a.id AS asset_id, a.filename, a.media_type, octet_length(a.bytes) AS length
     FROM digital_order_deliveries d JOIN orders o ON o.id = d.order_id
     JOIN businesses b ON b.id = o.business_id
     LEFT JOIN digital_assets a ON a.id = d.asset_id AND a.business_id = o.business_id
     WHERE d.token = $1 AND o.type = 'digital' AND o.paid_at IS NOT NULL AND o.status <> 'cancelled'
       AND (b.demo_profile IS NULL OR (b.subscription_status = 'trial' AND b.expires_at > NOW()))`,
    [token],
  );
  if (!delivery) return notFound();
  if (delivery.kind === "license" && delivery.license) {
    return new Response(delivery.license, { headers: { ...privateHeaders, "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (delivery.url) {
    const location = readDigitalUrl(delivery.url);
    return location ? new Response(null, { status: 302, headers: { ...privateHeaders, Location: location } }) : notFound();
  }

  const { asset_id: assetId, filename, media_type: mediaType, length } = delivery;
  if (!assetId || !filename || !mediaType || !length) return notFound();
  const video = delivery.kind === "video";
  const rangeHeader = video ? request.headers.get("Range") : null;
  const range = rangeHeader ? videoRange(rangeHeader, length) : null;
  if (rangeHeader && !range) {
    return new Response(null, { status: 416, headers: { ...privateHeaders, "Accept-Ranges": "bytes", "Content-Range": `bytes */${length}` } });
  }
  const start = range?.start ?? 0;
  const end = range?.end ?? length - 1;
  const { rows: [file] } = await query<{ bytes: Buffer }>(
    "SELECT substring(bytes FROM $2::integer FOR $3::integer) AS bytes FROM digital_assets WHERE id = $1",
    [assetId, start + 1, end - start + 1],
  );
  if (!file) return notFound();
  const encodedName = encodeURIComponent(filename.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  return new Response(new Uint8Array(file.bytes), {
    status: range ? 206 : 200,
    headers: {
      ...privateHeaders,
      "Content-Type": mediaType,
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": `${video ? "inline" : "attachment"}; filename*=UTF-8''${encodedName}`,
      ...(video ? { "Accept-Ranges": "bytes" } : {}),
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${length}` } : {}),
    },
  });
}
