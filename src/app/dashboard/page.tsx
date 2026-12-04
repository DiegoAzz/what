import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getSessionUser } from "@/lib/auth";
import ClientDashboard from "@/components/ClientDashboard";
import { tableIdPattern } from "@/lib/restaurant-table";
import { staffDestination } from "@/lib/tenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  manifest: "/panel.webmanifest",
  appleWebApp: { capable: true, title: "Panel WhatSaaS" },
  icons: { apple: "/tienda-icon-192.png" },
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ businessId?: string; tab?: string; sessionId?: string; orderId?: string; view?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/");
  if (user.role === "staff") redirect(await staffDestination(user.userId));

  const params = await searchParams;
  if (user.role === "superadmin" && !params.businessId) {
    redirect("/admin");
  }
  const initialTab = params.tab === "orders" || params.tab === "inbox" ? params.tab : "products";
  const inboxSession = initialTab === "inbox" && typeof params.sessionId === "string" && tableIdPattern.test(params.sessionId)
    ? params.sessionId : "";

  const orderId = initialTab === "orders" && typeof params.orderId === "string" && tableIdPattern.test(params.orderId)
    ? params.orderId : "";

  return (
    <ClientDashboard
      businessId={user.role === "superadmin" ? params.businessId : undefined}
      isSuperAdmin={user.role === "superadmin"}
      identity={{ name: user.name || user.email, role: user.role === "superadmin" ? "Superadministrador" : "Administrador" }}
      initialTab={initialTab}
      initialInboxSession={inboxSession}
      initialOrderId={orderId}
      initialBillView={initialTab === "orders" && params.view === "comandas"}
    />
  );
}
