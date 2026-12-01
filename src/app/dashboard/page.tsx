import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import ClientDashboard from "@/components/ClientDashboard";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ businessId?: string }>;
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
    />
  );
}
