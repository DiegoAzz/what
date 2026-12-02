import { createHash, randomBytes } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { notifyTableQuestion } from "@/lib/panel-push";
import { activeTableQuery, tableIdPattern, type ActiveTable } from "@/lib/restaurant-table";
import { tableChatPrefix, type TableChatMessage } from "@/lib/storefront-channel";

type Context = { params: Promise<{ id: string }> };
const cookieName = "table_chat";
const noStore = { "Cache-Control": "no-store" };

function unavailable() {
  return NextResponse.json({ error: "El chat de esta mesa no está disponible." }, { status: 404, headers: noStore });
}

function readToken(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function tableChatPhone(tableId: string, token: string) {
  const digest = createHash("sha256").update(`${tableId}:${token}`).digest("hex");
  return `${tableChatPrefix}${tableId}:${digest}`;
}

export async function GET(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!tableIdPattern.test(id)) return unavailable();
  const { rows: [table] } = await query<ActiveTable>(activeTableQuery, [id]);
  if (!table) return unavailable();

  const token = readToken(request);
  const messages = token ? (await query<TableChatMessage>(
    `SELECT m.id, m.sender, m.content, m.created_at
     FROM sessions s JOIN messages m ON m.session_id = s.id
     WHERE s.business_id = $1 AND s.phone = $2
     ORDER BY m.created_at DESC, m.id DESC LIMIT 100`,
    [table.business_id, tableChatPhone(table.id, token)]
  )).rows.reverse() : [];
  const response = NextResponse.json({ faq: table.table_faq_text, messages }, { headers: noStore });
  if (!token) {
    response.cookies.set(cookieName, randomBytes(32).toString("base64url"), {
      path: `/api/mesa/${id}/chat`, httpOnly: true, sameSite: "lax",
      secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60,
    });
  }
  return response;
}

export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!tableIdPattern.test(id)) return unavailable();
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Formato de mensaje inválido." }, { status: 415 });
  }
  if (Number(request.headers.get("content-length")) > 10000) {
    return NextResponse.json({ error: "El mensaje es demasiado largo." }, { status: 413 });
  }
  const body = await request.json().catch(() => null);
  const content = typeof body?.text === "string" ? body.text.trim() : "";
  if (!content || content.includes("\0") || content.length > 1000 || typeof body.requestId !== "string" || !tableIdPattern.test(body.requestId)) {
    return NextResponse.json({ error: "Escribe un mensaje de hasta 1.000 caracteres." }, { status: 400 });
  }
  const token = readToken(request);
  if (!token) {
    return NextResponse.json({ error: "Vuelve a abrir el chat y reintenta el envío." }, { status: 409 });
  }
  const messageKey = `mesa:${body.requestId.toLowerCase()}`;

  const result = await withTransaction(async (client) => {
    const { rows: [table] } = await client.query<ActiveTable>(`${activeTableQuery} FOR SHARE OF t`, [id]);
    if (!table) return null;
    const { rows: [session] } = await client.query<{ id: string; inbox_hidden: boolean; inbox_cleared_at: string | null }>(
      `INSERT INTO sessions (business_id, phone, contact_name, step, bot_paused)
       VALUES ($1, $2, $3, 'MODO_HUMANO', TRUE)
       ON CONFLICT (business_id, phone) DO UPDATE SET contact_name = EXCLUDED.contact_name
       RETURNING id, inbox_hidden, inbox_cleared_at`,
      [table.business_id, tableChatPhone(table.id, token), table.name]
    );
    const { rows: [existing] } = await client.query<TableChatMessage>(
      `SELECT id, sender, content, created_at FROM messages WHERE session_id = $1 AND wa_message_id = $2`,
      [session.id, messageKey]
    );
    if (existing) return { table, session, message: existing, notify: false };

    const { rows: [last] } = await client.query<{ sender: string }>(
      `SELECT sender FROM messages WHERE session_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2)
       ORDER BY created_at DESC, id DESC LIMIT 1`,
      [session.id, session.inbox_cleared_at]
    );
    const { rows: [message] } = await client.query<TableChatMessage>(
      `INSERT INTO messages (business_id, session_id, direction, sender, content, wa_message_id, created_at)
       VALUES ($1, $2, 'inbound', 'customer', $3, $4, clock_timestamp())
       RETURNING id, sender, content, created_at`,
      [table.business_id, session.id, content, messageKey]
    );
    await client.query("UPDATE sessions SET inbox_hidden = FALSE, last_interaction = $2 WHERE id = $1", [session.id, message.created_at]);
    return { table, session, message, notify: session.inbox_hidden || last?.sender !== "customer" };
  });

  if (!result) return unavailable();
  if (result.notify) {
    after(async () => {
      await notifyTableQuestion(result.table.business_id, result.session.id, result.table.name)
        .catch(() => console.error("[Aviso de chat de mesa] No se pudo enviar el aviso"));
    });
  }
  return NextResponse.json({ message: result.message }, { headers: noStore });
}
