export interface GeoPoint {
  lat: number;
  lng: number;
  displayName?: string;
}

export function getBogotaNow(): { dateStr: string; minutesNow: number } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  const minutesNow = Number(map.hour || 0) * 60 + Number(map.minute || 0);
  return { dateStr, minutesNow };
}

const OSM_HEADERS = {
  "User-Agent": "WhatSaaS-AppzPlay/1.0 (https://what.appzplay.online)",
  "Accept-Language": "es",
};

export async function geocodeAddress(addressQuery: string): Promise<GeoPoint | null> {
  const q = addressQuery.trim();
  if (!q) return null;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
    if (!Array.isArray(data) || data.length === 0) return null;
    const lat = Number(data[0].lat);
    const lng = Number(data[0].lon);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
    return { lat, lng, displayName: data[0].display_name };
  } catch {
    return null;
  }
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function calculateDeliveryRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<{ distanceKm: number; durationMin: number | null; source: "osrm" | "haversine" }> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=false`;
    const res = await fetch(url, {
      headers: OSM_HEADERS,
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        routes?: Array<{ distance?: number; duration?: number }>;
      };
      const route = data.routes?.[0];
      if (route?.distance !== undefined) {
        return {
          distanceKm: Math.round((route.distance / 1000) * 10) / 10,
          durationMin: route.duration ? Math.max(1, Math.round(route.duration / 60)) : null,
          source: "osrm",
        };
      }
    }
  } catch {
    // Fallback automático a Haversine
  }

  const straightKm = haversineKm(fromLat, fromLng, toLat, toLng);
  // Factor urbano 1.25 para aproximar recorrido por calles si OSRM no responde
  const approxRoadKm = Math.round(straightKm * 1.25 * 10) / 10;
  return {
    distanceKm: approxRoadKm,
    durationMin: Math.max(3, Math.round(approxRoadKm * 3)),
    source: "haversine",
  };
}

export function calculateDistanceShippingCost(
  distanceKm: number,
  pricePerKm: number,
  minShippingCost: number,
  currency?: string | null
): number {
  const raw = Math.max(minShippingCost, distanceKm * pricePerKm);
  if ((currency || "COP") === "COP") {
    return Math.round(raw / 500) * 500;
  }
  return Math.round(raw * 100) / 100;
}
