"use client";

import { useEffect, useRef } from "react";
import { X, ExternalLink, Navigation } from "lucide-react";

interface OsmRouteModalProps {
  storeLat: number | null;
  storeLng: number | null;
  storeName: string;
  customerLat: number;
  customerLng: number;
  customerName: string;
  customerAddress: string;
  distanceKm?: string;
  onClose: () => void;
}

export default function OsmRouteModal({
  storeLat,
  storeLng,
  storeName,
  customerLat,
  customerLng,
  customerName,
  customerAddress,
  distanceKm,
  onClose,
}: OsmRouteModalProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    let mapInstance: import("leaflet").Map | null = null;

    (async () => {
      if (!mapRef.current) return;
      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");
      if (!active || !mapRef.current) return;

      const map = L.map(mapRef.current).setView([customerLat, customerLng], 14);
      mapInstance = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const customerIcon = L.divIcon({
        className: "",
        html: `<div style="width:30px;height:30px;border-radius:9999px;background:#ef4444;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:15px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.4);">📍</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([customerLat, customerLng], { icon: customerIcon })
        .addTo(map)
        .bindPopup(`<b>${customerName}</b><br/>${customerAddress}`)
        .openPopup();

      if (storeLat != null && storeLng != null) {
        const storeIcon = L.divIcon({
          className: "",
          html: `<div style="width:30px;height:30px;border-radius:9999px;background:#10b981;color:#020617;display:flex;align-items:center;justify-content:center;font-size:15px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.4);">🏪</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        L.marker([storeLat, storeLng], { icon: storeIcon })
          .addTo(map)
          .bindPopup(`<b>${storeName}</b> (Local)`);

        const bounds = L.latLngBounds([
          [storeLat, storeLng],
          [customerLat, customerLng],
        ]);
        map.fitBounds(bounds, { padding: [50, 50] });

        try {
          const osrmRes = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${storeLng},${storeLat};${customerLng},${customerLat}?overview=full&geometries=geojson`
          );
          if (osrmRes.ok) {
            const osrmData = (await osrmRes.json()) as {
              routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
            };
            const coords = osrmData.routes?.[0]?.geometry?.coordinates;
            if (coords && coords.length > 0) {
              const latLngs = coords.map(([lng, lat]) => [lat, lng] as [number, number]);
              L.polyline(latLngs, { color: "#10b981", weight: 4 }).addTo(map);
              return;
            }
          }
        } catch {
          // Fallback línea recta
        }

        L.polyline(
          [
            [storeLat, storeLng],
            [customerLat, customerLng],
          ],
          { color: "#38bdf8", weight: 3, dashArray: "6 6" }
        ).addTo(map);
      }
    })();

    return () => {
      active = false;
      if (mapInstance) mapInstance.remove();
    };
  }, [storeLat, storeLng, storeName, customerLat, customerLng, customerName, customerAddress]);

  const gmapsUrl =
    storeLat != null && storeLng != null
      ? `https://www.google.com/maps/dir/?api=1&origin=${storeLat},${storeLng}&destination=${customerLat},${customerLng}`
      : `https://www.google.com/maps/search/?api=1&query=${customerLat},${customerLng}`;

  const osmUrl = `https://www.openstreetmap.org/?mlat=${customerLat}&mlon=${customerLng}#map=16/${customerLat}/${customerLng}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-2">
              <Navigation className="w-4 h-4 text-emerald-400" />
              Ruta de Domicilio · {customerName}
              {distanceKm && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-xs">
                  {distanceKm} km
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{customerAddress}</div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={mapRef} className="w-full h-80 z-0" />

        <div className="p-3 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-400">
            🏪 Local → 📍 Cliente ({customerLat.toFixed(5)}, {customerLng.toFixed(5)})
          </span>
          <div className="flex items-center gap-2">
            <a
              href={osmUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 flex items-center gap-1"
            >
              OpenStreetMap
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={gmapsUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold flex items-center gap-1"
            >
              Abrir ruta GPS
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
