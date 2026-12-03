import { handleChatMedia } from "@/lib/chat-media";
import { query } from "@/lib/db";
import { storefrontBusiness, storefrontIdentity } from "@/lib/storefront-server";

type Context = { params: Promise<{ slug: string }> };

async function media(request: Request, { params }: Context) {
  const { slug } = await params;
  return handleChatMedia(request, async (create) => {
    const business = await storefrontBusiness(slug);
    if (!business) return null;
    const identity = await storefrontIdentity(business.id, { create });
    const session = identity && (await query<{ id: string; advisor_ready: boolean }>(
      create
        ? `INSERT INTO sessions (business_id, phone, contact_name) VALUES ($1, $2, $3)
           ON CONFLICT (business_id, phone) DO UPDATE SET contact_name = COALESCE(sessions.contact_name, EXCLUDED.contact_name) RETURNING id, advisor_media_started_at IS NOT NULL AS advisor_ready`
        : "SELECT id, advisor_media_started_at IS NOT NULL AS advisor_ready FROM sessions WHERE business_id = $1 AND phone = $2",
      create ? [business.id, identity.phone, identity.account?.name ?? null] : [business.id, identity.phone],
    )).rows[0];

    return { businessId: business.id, sessionId: session?.id ?? null, advisorReady: Boolean(session?.advisor_ready), participant: "customer" };
  });
}

export { media as GET, media as POST };
