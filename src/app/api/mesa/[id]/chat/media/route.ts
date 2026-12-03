import type { NextRequest } from "next/server";
import { handleChatMedia } from "@/lib/chat-media";
import { query } from "@/lib/db";
import { activeTableQuery, tableIdPattern, type ActiveTable } from "@/lib/restaurant-table";
import { readTableChatToken, tableChatPhone } from "@/lib/table-chat-identity";

type Context = { params: Promise<{ id: string }> };

async function media(request: NextRequest, { params }: Context) {
  const { id } = await params;
  return handleChatMedia(request, async (create) => {
    const token = readTableChatToken(request);
    if (!token || !tableIdPattern.test(id)) return null;
    const { rows: [table] } = await query<ActiveTable>(activeTableQuery, [id]);
    if (!table) return null;
    const phone = tableChatPhone(table.id, token);
    const { rows: [session] } = await query<{ id: string; advisor_ready: boolean }>(
      create
        ? `INSERT INTO sessions (business_id, phone, contact_name, step, bot_paused)
           VALUES ($1, $2, $3, 'MODO_HUMANO', TRUE)
           ON CONFLICT (business_id, phone) DO UPDATE SET contact_name = EXCLUDED.contact_name RETURNING id, advisor_media_started_at IS NOT NULL AS advisor_ready`
        : "SELECT id, advisor_media_started_at IS NOT NULL AS advisor_ready FROM sessions WHERE business_id = $1 AND phone = $2",
      create ? [table.business_id, phone, table.name] : [table.business_id, phone],
    );

    return { businessId: table.business_id, sessionId: session?.id ?? null, advisorReady: Boolean(session?.advisor_ready), participant: "customer", tableName: table.name };
  });
}

export { media as GET, media as POST };
