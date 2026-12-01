import { NextResponse } from "next/server";
import { geocodeAddress } from "@/lib/geo";
import { requireClientBusiness } from "@/lib/tenant";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const q = String(searchParams.get("q") || "").trim();
  if (!q) return NextResponse.json({ error: "Falta dirección" }, { status: 400 });

  const point = await geocodeAddress(q);
  if (!point) {
    return NextResponse.json({ error: "No se encontró esa dirección en OpenStreetMap" }, { status: 404 });
  }
  return NextResponse.json({ point });
}
