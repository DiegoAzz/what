"use client";

import { X, ExternalLink, Navigation } from "lucide-react";
import OsmDeliveryMap from "./OsmDeliveryMap";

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

        <OsmDeliveryMap
          storeLat={storeLat}
          storeLng={storeLng}
          storeName={storeName}
          customerLat={customerLat}
          customerLng={customerLng}
          customerName={customerName}
          customerAddress={customerAddress}
          heightClass="h-80"
        />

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
