import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { inboxReplyMessage } from "@/lib/inbox-replies";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";
import { isStorefrontPhone } from "@/lib/storefront-channel";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const signals = `WITH signals AS (
    SELECT s.id, s.last_interaction, s.advisor_requested_at,
      COALESCE(c.caller = 'customer' AND c.answer_sdp IS NULL AND c.expires_at > NOW()
        AND c.started_at >= s.advisor_media_started_at, FALSE) AS incoming_call,
      CASE WHEN s.phone LIKE 'web:mesa-chat:%' OR s.advisor_media_started_at IS NOT NULL THEN
        COALESCE((SELECT m.sender = 'customer' FROM messages m WHERE m.session_id = s.id
          AND ${inboxReplyMessage}
          AND (s.inbox_cleared_at IS NULL OR m.created_at > s.inbox_cleared_at)
          AND (s.phone LIKE 'web:mesa-chat:%' OR m.created_at >= s.advisor_media_started_at)
          ORDER BY m.created_at DESC, m.id DESC LIMIT 1), FALSE)
      ELSE FALSE END AS awaiting_reply
    FROM sessions s LEFT JOIN chat_calls c ON c.session_id = s.id
    WHERE s.business_id = $1 AND NOT s.inbox_hidden AND s.phone NOT LIKE 'web:table:%'
  ), marked AS (
    SELECT *, (incoming_call OR advisor_requested_at IS NOT NULL OR awaiting_reply) AS needs_attention FROM signals
  )`;
  if (searchParams.get("summary") === "1") {
    const { rows: [summary] } = await query<{ pending_count: number }>(
      `${signals} SELECT COUNT(*)::int AS pending_count FROM marked WHERE needs_attention`, [ctx.business.id],
    );
    return NextResponse.json({ pendingCount: summary.pending_count });
  }

  const sessionId = searchParams.get("sessionId");
  const sessionsRes = await query<{ pending_count: number }>(
    `${signals}
     SELECT s.*, mark.incoming_call, mark.awaiting_reply, COUNT(*) FILTER (WHERE mark.needs_attention) OVER ()::int AS pending_count,
       (SELECT m.content FROM messages m WHERE m.session_id = s.id AND NOT m.inbox_hidden
          AND (s.inbox_cleared_at IS NULL OR m.created_at > s.inbox_cleared_at)
        ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message
     FROM marked mark JOIN sessions s ON s.id = mark.id
     ORDER BY mark.incoming_call DESC, (mark.advisor_requested_at IS NOT NULL) DESC, mark.awaiting_reply DESC, mark.last_interaction DESC, s.id
     LIMIT 50`,
    [ctx.business.id]
  );

  let messages: unknown[] = [];
  if (sessionId) {
    const msgsRes = await query(
      `SELECT * FROM (
         SELECT m.* FROM messages m JOIN sessions s ON s.id = m.session_id
         WHERE m.business_id = $1 AND m.session_id = $2 AND NOT s.inbox_hidden AND NOT m.inbox_hidden
           AND s.phone NOT LIKE 'web:table:%' AND (s.inbox_cleared_at IS NULL OR m.created_at > s.inbox_cleared_at)
         ORDER BY m.created_at DESC, m.id DESC LIMIT 200
       ) latest ORDER BY created_at, id`,
      [ctx.business.id, sessionId]
    );
    messages = msgsRes.rows;
  }

  return NextResponse.json({ sessions: sessionsRes.rows, messages, pendingCount: sessionsRes.rows[0]?.pending_count ?? 0 });
}

export async function POST(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const sessionId = String(body.sessionId || "");
  if (!sessionId) return NextResponse.json({ error: "Falta sessionId" }, { status: 400 });

  const sessionRes = await query<{ id: string; phone: string }>(
    "SELECT id, phone FROM sessions WHERE id = $1 AND business_id = $2 AND NOT inbox_hidden AND phone NOT LIKE 'web:table:%'",
    [sessionId, ctx.business.id]
  );
  if (sessionRes.rowCount === 0) {
    return NextResponse.json({ error: "Sesión no encontrada" }, { status: 404 });
  }
  const session = sessionRes.rows[0];

  // Alternar pausa del bot
  if (body.action === "toggle_pause") {
    const botPaused = Boolean(body.botPaused);
    await query(`UPDATE sessions SET bot_paused = $2, advisor_requested_at = CASE WHEN $2 THEN advisor_requested_at ELSE NULL END,
       advisor_media_started_at = CASE WHEN $2 THEN advisor_media_started_at ELSE NULL END,
       advisor_previous_pause = CASE WHEN $2 THEN advisor_previous_pause ELSE NULL END WHERE id = $1`, [session.id, botPaused]);
    return NextResponse.json({ ok: true, bot_paused: botPaused });
  }

  // Enviar la respuesta por el canal de la sesión.
  const text = String(body.text || "").trim();
  if (!text) return NextResponse.json({ error: "Mensaje vacío" }, { status: 400 });

  const storefront = isStorefrontPhone(session.phone);
  const config = buildWhatsAppConfig(ctx.business, storefront);
  const sent = await sendWhatsAppText(config, session.phone, text);

  const storedText = sent.sendError ? `${text}\n⚠️ [Error envío WhatsApp: ${sent.sendError}]` : text;
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, 'outbound', 'human', 'text', $3, $4)`,
    [ctx.business.id, session.id, storedText, sent.waMessageId || null]
  );

  // Pausar bot automáticamente cuando el humano responde
  await query(
    `UPDATE sessions SET last_interaction = NOW(),
       bot_paused = CASE WHEN $3 AND advisor_requested_at IS NOT NULL THEN bot_paused ELSE TRUE END,
       advisor_requested_at = CASE WHEN $2 AND NOT $3 THEN NULL ELSE advisor_requested_at END WHERE id = $1`,
    [session.id, storefront || (!config.dryRun && Boolean(sent.waMessageId) && !sent.sendError), storefront],
  );

  return NextResponse.json({ ok: true, sendError: sent.sendError || null });
}

export async function DELETE(request: Request) {
  const body = await request.json();
  const ctx = await requireClientBusiness(body.businessId);
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const scope = String(body.scope || "");

  if (scope === "message") {
    const messageId = String(body.messageId || "");
    if (!messageId) return NextResponse.json({ error: "Falta messageId" }, { status: 400 });
    await query("UPDATE messages SET inbox_hidden = TRUE WHERE id = $1 AND business_id = $2", [
      messageId,
      ctx.business.id,
    ]);
    return NextResponse.json({ ok: true });
  }

  if (scope === "chat" || scope === "hide") {
    const sessionId = String(body.sessionId || "");
    if (!sessionId) return NextResponse.json({ error: "Falta sessionId" }, { status: 400 });
    const updated = await query(
      `UPDATE sessions SET inbox_cleared_at = NOW(), inbox_hidden = inbox_hidden OR $3, advisor_requested_at = NULL,
         bot_paused = COALESCE(advisor_previous_pause, bot_paused), advisor_media_started_at = NULL, advisor_previous_pause = NULL
       WHERE id = $1 AND business_id = $2 AND phone NOT LIKE 'web:table:%'`,
      [sessionId, ctx.business.id, scope === "hide"]
    );
    return updated.rowCount
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Sesión no encontrada" }, { status: 404 });
  }

  if (scope === "all") {
    await query(
      `UPDATE sessions SET inbox_cleared_at = NOW(), inbox_hidden = TRUE, advisor_requested_at = NULL,
         bot_paused = COALESCE(advisor_previous_pause, bot_paused), advisor_media_started_at = NULL, advisor_previous_pause = NULL
       WHERE business_id = $1 AND phone NOT LIKE 'web:table:%'`,
      [ctx.business.id]
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Alcance inválido" }, { status: 400 });
}
