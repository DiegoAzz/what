import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";
import { isStorefrontPhone } from "@/lib/storefront-channel";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const sessionId = searchParams.get("sessionId");
  const sessionsRes = await query(
    `SELECT s.*,
            (SELECT m.content FROM messages m WHERE m.session_id = s.id AND NOT m.inbox_hidden
               AND (s.inbox_cleared_at IS NULL OR m.created_at > s.inbox_cleared_at)
             ORDER BY m.created_at DESC LIMIT 1) AS last_message
     FROM sessions s
     WHERE s.business_id = $1 AND NOT s.inbox_hidden AND s.phone NOT LIKE 'web:table:%'
     ORDER BY (s.advisor_requested_at IS NOT NULL) DESC, s.last_interaction DESC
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

  return NextResponse.json({ sessions: sessionsRes.rows, messages });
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
    await query("UPDATE sessions SET bot_paused = $2, advisor_requested_at = CASE WHEN $2 THEN advisor_requested_at ELSE NULL END WHERE id = $1", [session.id, botPaused]);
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
    `UPDATE sessions SET bot_paused = TRUE, last_interaction = NOW(),
       advisor_requested_at = CASE WHEN $2 THEN NULL ELSE advisor_requested_at END WHERE id = $1`,
    [session.id, storefront || (!config.dryRun && Boolean(sent.waMessageId) && !sent.sendError)],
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
      `UPDATE sessions SET inbox_cleared_at = NOW(), inbox_hidden = inbox_hidden OR $3, advisor_requested_at = NULL
       WHERE id = $1 AND business_id = $2 AND phone NOT LIKE 'web:table:%'`,
      [sessionId, ctx.business.id, scope === "hide"]
    );
    return updated.rowCount
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Sesión no encontrada" }, { status: 404 });
  }

  if (scope === "all") {
    await query(
      `UPDATE sessions SET inbox_cleared_at = NOW(), inbox_hidden = TRUE, advisor_requested_at = NULL
       WHERE business_id = $1 AND phone NOT LIKE 'web:table:%'`,
      [ctx.business.id]
    );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Alcance inválido" }, { status: 400 });
}
