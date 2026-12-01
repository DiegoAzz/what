import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AdminDashboard from "@/components/AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  if (user.role !== "superadmin") redirect("/dashboard");

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online";
  const webhookUrl = `${baseUrl.replace(/\/$/, "")}/api/webhook/whatsapp`;
  const verifyToken = process.env.META_VERIFY_TOKEN || "what_appzplay_verify_2026";

  return <AdminDashboard adminEmail={user.email} webhookUrl={webhookUrl} verifyToken={verifyToken} />;
}
