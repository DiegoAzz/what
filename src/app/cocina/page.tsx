import type { Metadata } from "next";
import StaffModulePage from "@/components/StaffModulePage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cocina", robots: { index: false, follow: false } };

export default function KitchenPage() {
  return <StaffModulePage module="kitchen" />;
}
