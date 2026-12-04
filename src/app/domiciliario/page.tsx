import type { Metadata } from "next";
import StaffModulePage from "@/components/StaffModulePage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mis entregas", robots: { index: false, follow: false } };

export default function DriverPage() {
  return <StaffModulePage module="driver" />;
}
