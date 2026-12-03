import { handleChatMedia } from "@/lib/chat-media";
import { query } from "@/lib/db";
import { tableIdPattern } from "@/lib/restaurant-table";
import { requireClientBusiness } from "@/lib/tenant";

async function media(request: Request) {
  const { searchParams } = new URL(request.url);
  return handleChatMedia(request, async () => {
    const businessId = searchParams.get("businessId");
    if (businessId && !tableIdPattern.test(businessId)) return null;
    const ctx = await requireClientBusiness(businessId);
    const sessionId = searchParams.get("sessionId") ?? "";
    if (!ctx || !tableIdPattern.test(sessionId)) return null;
    const { rows: [session] } = await query<{ advisor_ready: boolean }>(
      `SELECT advisor_media_started_at IS NOT NULL AS advisor_ready FROM sessions WHERE id = $1 AND business_id = $2 AND NOT inbox_hidden
       AND phone LIKE 'web:%' AND phone NOT LIKE 'web:table:%'`,
      [sessionId, ctx.business.id],
    );
    return session ? { businessId: ctx.business.id, sessionId, advisorReady: session.advisor_ready, participant: "human" } : null;
  });
}

export { media as GET, media as POST };
