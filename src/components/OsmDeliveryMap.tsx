"use client";

import { useEffect, useRef } from "react";

interface OsmDeliveryMapProps {
  storeLat: number | null;
  storeLng: number | null;
  storeName: string;
  customerLat: number;
  customerLng: number;
  customerName: string;
  customerAddress: string;
  heightClass?: string;
}

export default function OsmDeliveryMap({
  storeLat,
  storeLng,
  storeName,
  customerLat,
  customerLng,
  customerName,
  customerAddress,
  heightClass = "h-80",
}: OsmDeliveryMapProps) {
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

  return <div ref={mapRef} className={`w-full ${heightClass} z-0`} />;
}
