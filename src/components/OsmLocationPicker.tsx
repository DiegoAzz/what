"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Search } from "lucide-react";

const QUICK_CITIES = [
  { name: "Cartagena", lat: 10.391049, lng: -75.479426 },
  { name: "Bogotá", lat: 4.710989, lng: -74.072092 },
  { name: "Medellín", lat: 6.244203, lng: -75.581212 },
  { name: "Barranquilla", lat: 10.96854, lng: -74.78132 },
  { name: "Cali", lat: 3.451647, lng: -76.531985 },
];

interface OsmLocationPickerProps {
  businessId?: string;
  lat: number | null;
  lng: number | null;
  address: string;
  onChange: (lat: number, lng: number, address?: string) => void;
}

export default function OsmLocationPicker({
  businessId,
  lat,
  lng,
  address,
  onChange,
}: OsmLocationPickerProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<import("leaflet").Map | null>(null);
  const markerRef = useRef<import("leaflet").Marker | null>(null);
  const [searchText, setSearchText] = useState(address || "");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      if (!mapRef.current || leafletMapRef.current) return;
      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");
      if (!active || !mapRef.current) return;

      const initLat = lat ?? 6.2442;
      const initLng = lng ?? -75.5812;
      const map = L.map(mapRef.current).setView([initLat, initLng], lat != null ? 15 : 12);
      leafletMapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: "",
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#10b981;color:#020617;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.4);">🏪</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });

      if (lat != null && lng != null) {
        markerRef.current = L.marker([lat, lng], { icon: pinIcon }).addTo(map);
      }

      map.on("click", (ev) => {
        const { lat: cLat, lng: cLng } = ev.latlng;
        if (!markerRef.current) {
          markerRef.current = L.marker([cLat, cLng], { icon: pinIcon }).addTo(map);
        } else {
          markerRef.current.setLatLng([cLat, cLng]);
        }
        onChange(Number(cLat.toFixed(6)), Number(cLng.toFixed(6)));
      });
    })();

    return () => {
      active = false;
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    (async () => {
      if (lat == null || lng == null || !leafletMapRef.current) return;
      const L = (await import("leaflet")).default;
      const pinIcon = L.divIcon({
        className: "",
        html: `<div style="width:28px;height:28px;border-radius:9999px;background:#10b981;color:#020617;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.4);">🏪</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      if (!markerRef.current) {
        markerRef.current = L.marker([lat, lng], { icon: pinIcon }).addTo(leafletMapRef.current);
      } else {
        markerRef.current.setLatLng([lat, lng]);
      }
      leafletMapRef.current.setView([lat, lng], 15);
    })();
  }, [lat, lng]);

  async function handleSearch() {
    if (!searchText.trim()) return;
    setSearching(true);
    setSearchError("");
    try {
      const bizParam = businessId ? `&businessId=${encodeURIComponent(businessId)}` : "";
      const res = await fetch(
        `/api/client/geocode?q=${encodeURIComponent(searchText.trim())}${bizParam}`
      );
      const data = await res.json();
      if (!res.ok) {
        setSearchError(data.error || "No se encontró la dirección");
        return;
      }
      onChange(data.point.lat, data.point.lng, searchText.trim());
    } catch {
      setSearchError("Error consultando OpenStreetMap");
    } finally {
      setSearching(false);
    }
  }

  function useBrowserLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setSearchError("Tu navegador no permite geolocalización.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSearchError("");
        onChange(
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
          searchText.trim() || "Mi ubicación actual"
        );
      },
      () => setSearchError("No se pudo obtener tu GPS. Puedes elegir una ciudad o hacer clic en el mapa."),
      { timeout: 5000 }
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5 items-center text-[11px]">
        <span className="text-slate-400">Ir rápido a:</span>
        {QUICK_CITIES.map((city) => (
          <button
            key={city.name}
            type="button"
            onClick={() => {
              setSearchError("");
              setSearchText(`${city.name}, Colombia`);
              onChange(city.lat, city.lng, `${city.name}, Colombia`);
            }}
            className="px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
          >
            {city.name}
          </button>
        ))}
        <button
          type="button"
          onClick={useBrowserLocation}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 cursor-pointer"
        >
          <Navigation className="w-3 h-3" />
          Mi GPS
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Busca tu local ej: Los Caracoles, Cartagena, Colombia"
          className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs"
        />
        <button
          type="button"
          onClick={handleSearch}
          disabled={searching}
          className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs flex items-center gap-1.5 cursor-pointer"
        >
          <Search className="w-3.5 h-3.5 text-emerald-400" />
          {searching ? "Buscando..." : "Buscar en OSM"}
        </button>
      </div>
      {searchError && <div className="text-xs text-amber-300">{searchError}</div>}
      <div
        ref={mapRef}
        className="w-full h-56 rounded-xl border border-slate-700 overflow-hidden z-0"
      />
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 text-emerald-400" />
          Haz clic en el mapa para mover el pin de tu local
        </span>
        <span className="font-mono">
          {lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : "Sin ubicación"}
        </span>
      </div>
    </div>
  );
}
