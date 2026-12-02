import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { requireClientBusiness } from "@/lib/tenant";
import { buildWhatsAppConfig, sendWhatsAppText } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const ctx = await requireClientBusiness(searchParams.get("businessId"));
  if (!ctx) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const sessionId = searchParams.get("sessionId");
  const sessionsRes = await query(
    `SELECT s.*,
            (SELECT m.content FROM messages m WHERE m.session_id = s.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
     FROM sessions s
     WHERE s.business_id = $1
     ORDER BY s.last_interaction DESC
     LIMIT 50`,
    [ctx.business.id]
  );

  let messages: unknown[] = [];
  if (sessionId) {
    const msgsRes = await query(
      `SELECT * FROM messages WHERE business_id = $1 AND session_id = $2 ORDER BY created_at ASC LIMIT 200`,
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
    "SELECT id, phone FROM sessions WHERE id = $1 AND business_id = $2",
    [sessionId, ctx.business.id]
  );
  if (sessionRes.rowCount === 0) {
    return NextResponse.json({ error: "Sesión no encontrada" }, { status: 404 });
  }
  const session = sessionRes.rows[0];

  // Alternar pausa del bot
  if (body.action === "toggle_pause") {
    const botPaused = Boolean(body.botPaused);
    await query("UPDATE sessions SET bot_paused = $2 WHERE id = $1", [session.id, botPaused]);
    return NextResponse.json({ ok: true, bot_paused: botPaused });
  }

  // Enviar mensaje humano manual por WhatsApp (Meta o Twilio)
  const text = String(body.text || "").trim();
  if (!text) return NextResponse.json({ error: "Mensaje vacío" }, { status: 400 });

  const sent = await sendWhatsAppText(
    buildWhatsAppConfig(ctx.business),
    session.phone,
    text
  );

  const storedText = sent.sendError ? `${text}\n⚠️ [Error envío WhatsApp: ${sent.sendError}]` : text;
  await query(
    `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
     VALUES ($1, $2, 'outbound', 'human', 'text', $3, $4)`,
    [ctx.business.id, session.id, storedText, sent.waMessageId || null]
  );

  // Pausar bot automáticamente cuando el humano responde
  await query("UPDATE sessions SET bot_paused = TRUE, last_interaction = NOW() WHERE id = $1", [
    session.id,
  ]);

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
    await query("DELETE FROM messages WHERE id = $1 AND business_id = $2", [
      messageId,
      ctx.business.id,
    ]);
    return NextResponse.json({ ok: true });
  }

  if (scope === "chat") {
    const sessionId = String(body.sessionId || "");
    if (!sessionId) return NextResponse.json({ error: "Falta sessionId" }, { status: 400 });
    await withTransaction(async (client) => {
      await client.query("DELETE FROM messages WHERE session_id = $1 AND business_id = $2", [
        sessionId,
        ctx.business.id,
      ]);
      await client.query(
        `UPDATE sessions
         SET step = 'INICIO',
             selected_product_id = NULL,
             captured_data = '{}'::jsonb,
             bot_paused = FALSE,
             last_interaction = NOW()
         WHERE id = $1 AND business_id = $2`,
        [sessionId, ctx.business.id]
      );
    });
    return NextResponse.json({ ok: true });
  }

  if (scope === "all") {
    await withTransaction(async (client) => {
      await client.query("DELETE FROM messages WHERE business_id = $1", [ctx.business.id]);
      await client.query(
        `DELETE FROM sessions s
         WHERE s.business_id = $1
           AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id = s.id)
           AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.session_id = s.id)`,
        [ctx.business.id]
      );
      await client.query(
        `UPDATE sessions
         SET step = 'INICIO',
             selected_product_id = NULL,
             captured_data = '{}'::jsonb,
             bot_paused = FALSE
         WHERE business_id = $1`,
        [ctx.business.id]
      );
    });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Alcance inválido" }, { status: 400 });
}
