import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import AdminDashboard from "@/components/AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  if (user.role !== "superadmin") redirect("/dashboard");

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://what.appzplay.online";
  const cleanBase = baseUrl.replace(/\/$/, "");
  const webhookUrl = `${cleanBase}/api/webhook/whatsapp`;
  const twilioWebhookUrl = `${cleanBase}/api/webhook/twilio`;
  const verifyToken = process.env.META_VERIFY_TOKEN || "what_appzplay_verify_2026";

  return (
    <AdminDashboard
      identity={{ name: user.name || user.email, role: "Superadministrador" }}
      webhookUrl={webhookUrl}
      twilioWebhookUrl={twilioWebhookUrl}
      verifyToken={verifyToken}
    />
  );
}
