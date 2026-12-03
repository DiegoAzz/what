import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { orderTrackingIdPattern } from "@/lib/order-ready";

export const viewport: Viewport = { themeColor: "#020617" };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Seguimiento de tu pedido",
    manifest: orderTrackingIdPattern.test(id) ? `/pedido/${id.toLowerCase()}/manifest` : undefined,
    appleWebApp: { capable: true, title: "Mi pedido" },
    icons: { apple: "/tienda-icon-192.png" },
    robots: { index: false },
    referrer: "same-origin",
  };
}

export default function TrackingLayout({ children }: { children: ReactNode }) {
  return children;
}
