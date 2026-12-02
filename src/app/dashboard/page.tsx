import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSessionUser } from "@/lib/auth";
import ClientDashboard from "@/components/ClientDashboard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  manifest: "/panel.webmanifest",
  appleWebApp: { capable: true, title: "Panel WhatSaaS" },
  icons: { apple: "/tienda-icon-192.png" },
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ businessId?: string; tab?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/");

  const params = await searchParams;
  if (user.role === "superadmin" && !params.businessId) {
    redirect("/admin");
  }

  return (
    <ClientDashboard
      businessId={user.role === "superadmin" ? params.businessId : undefined}
      isSuperAdmin={user.role === "superadmin"}
      initialTab={params.tab === "orders" ? "orders" : "products"}
    />
  );
}
