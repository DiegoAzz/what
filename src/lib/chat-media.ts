import { createHmac } from "node:crypto";
import { after } from "next/server";
import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import { inboxReplyMessage } from "./inbox-replies";
import { advisorInboxPath, notifyAdvisorWaiting, notifyAdvisorMessage, notifyTableQuestion, sendPanelPush } from "./panel-push";
import { tableIdPattern as uuid } from "./restaurant-table";
import { voiceNoteLimit, type ChatCall, type ChatHandoffAction, type ChatParticipant } from "./chat-media-types";

export type ChatAccess = {
  businessId: string;
  sessionId: string | null;
  participant: ChatParticipant;
  tableName?: string;
  advisorReady: boolean;
};

type ResolveChat = (create: boolean) => Promise<ChatAccess | null>;
type StoredCall = {
  id: string;
  caller: ChatParticipant;
  caller_device: string;
  answer_device: string | null;
  offer_sdp: string;
  answer_sdp: string | null;
};

const privateHeaders = { "Cache-Control": "private, no-store" };
const maxSignalBytes = 24 * 1024;

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: privateHeaders });
}

function unavailable() {
  return json({ error: "La conversación no está disponible." }, 404);
}

async function readBytes(request: Request, max: number) {
  if (Number(request.headers.get("content-length")) > max || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function audioType(bytes: Buffer, mime: string) {
  if (mime === "audio/mp4" && bytes.toString("ascii", 4, 8) === "ftyp") return mime;
  if (mime === "audio/webm" && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return mime;
  if (mime === "audio/ogg" && bytes.toString("ascii", 0, 4) === "OggS") return mime;
  return null;
}

async function playVoice(request: Request, access: ChatAccess, id: string) {
  if (!access.sessionId || !uuid.test(id)) return unavailable();
  const { rows: [voice] } = await query<{ media_type: string; bytes: Buffer }>(
    `SELECT v.media_type, v.bytes
     FROM chat_voice_notes v JOIN messages m ON m.id = v.message_id JOIN sessions s ON s.id = m.session_id
     WHERE m.id = $1 AND m.session_id = $2 AND m.business_id = $3
       AND ($4 = 'customer' OR (NOT s.inbox_hidden AND NOT m.inbox_hidden
         AND (s.inbox_cleared_at IS NULL OR m.created_at > s.inbox_cleared_at)))`,
    [id, access.sessionId, access.businessId, access.participant],
  );
  if (!voice) return unavailable();

  const size = voice.bytes.length;
  const headers = new Headers({
    ...privateHeaders,
    "Content-Type": voice.media_type,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  const range = request.headers.get("range");
  if (!range) {
    headers.set("Content-Length", String(size));
    return new Response(new Uint8Array(voice.bytes), { headers });
  }

  const bounds = /^bytes=(\d*)-(\d*)$/.exec(range);
  const start = bounds?.[1] ? Number(bounds[1]) : Math.max(0, size - Number(bounds?.[2]));
  const end = bounds?.[1] && bounds[2] ? Math.min(Number(bounds[2]), size - 1) : size - 1;
  if (!bounds || (!bounds[1] && !bounds[2]) || !Number.isSafeInteger(start) || start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Length", String(end - start + 1));
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(new Uint8Array(voice.bytes.subarray(start, end + 1)), { status: 206, headers });
}

async function lockChat(client: PoolClient, access: ChatAccess) {
  const { rows: [session] } = await client.query<{
    inbox_hidden: boolean;
    advisor_requested_at: string | null;
    inbox_cleared_at: Date | null;
    advisor_media_started_at: Date | null;
  }>(
    "SELECT inbox_hidden, advisor_requested_at, inbox_cleared_at, advisor_media_started_at FROM sessions WHERE id = $1 AND business_id = $2 FOR UPDATE",
    [access.sessionId, access.businessId],
  );
  return session && (access.participant === "customer" || !session.inbox_hidden) ? session : null;
}

function notifyHandoff(access: ChatAccess, sessionId: string) {
  after(async () => {
    const alert = access.tableName
      ? notifyTableQuestion(access.businessId, sessionId, access.tableName)
      : notifyAdvisorWaiting(access.businessId, sessionId);
    await alert.catch(() => console.error("[Chat] No se pudo avisar de la solicitud de asesor"));
  });
}

async function saveVoice(request: Request, mime: string, resolve: ResolveChat) {
  const requestId = request.headers.get("x-message-id") ?? "";
  if (!uuid.test(requestId)) return json({ error: "Identificador de nota inválido." }, 400);
  const bytes = await readBytes(request, voiceNoteLimit);
  if (!bytes) return json({ error: "La nota debe pesar menos de 2 MB." }, 413);
  const mediaType = audioType(bytes, mime);
  if (!mediaType) return json({ error: "El navegador envió un formato de audio incompatible." }, 415);
  const access = await resolve(false);
  if (!access?.sessionId) return unavailable();
  const sessionId = access.sessionId;
  const incoming = access.participant === "customer";

  const result = await withTransaction(async (client) => {
    const session = await lockChat(client, access);
    if (!session) return null;
    if (!session.advisor_media_started_at) return "handoff" as const;

    const messageKey = `voice:${access.participant}:${requestId.toLowerCase()}`;
    const { rows: [duplicate] } = await client.query<{ id: string }>(
      "SELECT id FROM messages WHERE session_id = $1 AND wa_message_id = $2", [sessionId, messageKey],
    );
    if (duplicate) return { id: duplicate.id, notify: false };

    const { rows: [recent] } = await client.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM messages
       WHERE session_id = $1 AND sender = $2 AND msg_type = 'audio' AND created_at > NOW() - INTERVAL '1 minute'`,
      [sessionId, access.participant],
    );
    if (recent.count >= 6) return "limited" as const;

    const last = incoming && (await client.query<{ sender: string }>(
      `SELECT m.sender FROM messages m WHERE m.session_id = $1 AND ${inboxReplyMessage}
       AND ($2::timestamptz IS NULL OR m.created_at >= $2)
       AND ($3::timestamptz IS NULL OR m.created_at > $3)
       ORDER BY m.created_at DESC, m.id DESC LIMIT 1`,
      [sessionId, access.tableName ? null : session.advisor_media_started_at, session.inbox_cleared_at],
    )).rows[0];
    const { rows: [message] } = await client.query<{ id: string }>(
      `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content, wa_message_id)
       VALUES ($1, $2, $3, $4, 'audio', 'Nota de voz', $5) RETURNING id`,
      [access.businessId, sessionId, incoming ? "inbound" : "outbound", access.participant, messageKey],
    );
    await client.query("INSERT INTO chat_voice_notes (message_id, media_type, bytes) VALUES ($1, $2, $3)", [message.id, mediaType, bytes]);
    await client.query("UPDATE sessions SET last_interaction = NOW(), inbox_hidden = FALSE WHERE id = $1", [sessionId]);
    return { id: message.id, notify: incoming && (!last || last.sender !== "customer") };
  });
  if (!result) return unavailable();
  if (result === "handoff") return json({ error: "La nota de voz se habilita cuando el asesor acepta tu solicitud." }, 409);
  if (result === "limited") return json({ error: "Espera un momento antes de enviar otra nota." }, 429);
  if (result.notify) after(async () => {
    const notice = access.tableName
      ? notifyTableQuestion(access.businessId, sessionId, access.tableName)
      : notifyAdvisorMessage(access.businessId, sessionId);
    await notice.catch(() => console.error("[Aviso del panel] No se pudo avisar de la nota de voz"));
  });
  return json({ id: result.id });
}

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
  const urls = process.env.CHAT_TURN_URLS?.split(",").map((url) => url.trim()).filter((url) => /^turns?:/.test(url));
  const secret = process.env.CHAT_TURN_SECRET;
  if (urls?.length && secret) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:whatsaas`;
    servers.push({ urls, username, credential: createHmac("sha1", secret).update(username).digest("base64") });
  }
  return servers;
}

async function readCall(access: ChatAccess, device: string): Promise<ChatCall | null> {
  if (!access.sessionId || !access.advisorReady || !uuid.test(device)) return null;
  const { rows: [call] } = await query<StoredCall>(
    `SELECT c.id, c.caller, c.caller_device, c.answer_device, c.offer_sdp, c.answer_sdp
     FROM chat_calls c JOIN sessions s ON s.id = c.session_id
     WHERE c.session_id = $1 AND c.expires_at > NOW() AND c.started_at >= s.advisor_media_started_at`,
    [access.sessionId],
  );
  if (!call) return null;
  const outgoing = call.caller === access.participant;
  const owned = (outgoing ? call.caller_device : call.answer_device) === device;
  return {
    id: call.id,
    caller: call.caller,
    status: call.answer_sdp ? "answered" : "ringing",
    owned,
    offer: !outgoing && !call.answer_sdp ? call.offer_sdp : undefined,
    answer: outgoing && owned ? call.answer_sdp ?? undefined : undefined,
  };
}

const handoffActions = new Set(["handoff-request", "handoff-accept", "handoff-decline", "handoff-end"]);

async function updateHandoff(action: ChatHandoffAction, resolve: ResolveChat) {
  const access = await resolve(action === "handoff-request");
  if (!access?.sessionId) return unavailable();
  const sessionId = access.sessionId;
  const incoming = access.participant === "customer";
  if ((action === "handoff-request" && (!incoming || !access.tableName))
      || ((action === "handoff-accept" || action === "handoff-decline") && incoming)) return unavailable();

  const result = await withTransaction(async (client) => {
    const session = await lockChat(client, access);
    if (!session) return null;
    const active = Boolean(session.advisor_media_started_at);
    const pending = Boolean(session.advisor_requested_at);
    let message: string;

    if (action === "handoff-request") {
      if (active || pending) return { notify: false };
      await client.query(
        "UPDATE sessions SET advisor_requested_at = NOW(), inbox_hidden = FALSE, last_interaction = NOW() WHERE id = $1",
        [sessionId],
      );
      message = "Solicitó hablar con un asesor.";
    } else if (action === "handoff-accept") {
      if (!pending || active) return "closed" as const;
      await client.query(
        `UPDATE sessions SET advisor_previous_pause = bot_paused, bot_paused = TRUE,
           advisor_media_started_at = clock_timestamp(), advisor_requested_at = NULL, last_interaction = NOW() WHERE id = $1`,
        [sessionId],
      );
      message = "El asesor aceptó tu solicitud. Ya puedes enviar notas de voz o llamar.";
    } else {
      if (!pending && !active) return { notify: false };
      if (action === "handoff-decline" && (!pending || active)) return "closed" as const;
      await client.query(
        `UPDATE sessions SET advisor_requested_at = NULL, advisor_media_started_at = NULL,
           bot_paused = COALESCE(advisor_previous_pause, bot_paused), advisor_previous_pause = NULL, last_interaction = NOW() WHERE id = $1`,
        [sessionId],
      );
      await client.query(
        "UPDATE chat_calls SET expires_at = NOW(), offer_sdp = '', answer_sdp = NULL WHERE session_id = $1 AND expires_at > NOW()",
        [sessionId],
      );
      message = action === "handoff-decline"
        ? "El asesor no está disponible en este momento. Puedes continuar con tu pedido."
        : active ? "Atención con asesor finalizada." : "Solicitud de asesor cancelada.";
    }

    await client.query(
      `INSERT INTO messages (business_id, session_id, direction, sender, msg_type, content)
       VALUES ($1, $2, $3, $4, 'handoff', $5)`,
      [access.businessId, sessionId, incoming ? "inbound" : "outbound", access.participant, message],
    );
    return { notify: action === "handoff-request" };
  });

  if (!result) return unavailable();
  if (result === "closed") return json({ error: "La solicitud ya se atendió o fue cancelada." }, 409);
  if (result.notify) notifyHandoff(access, sessionId);
  return json({ ok: true });
}

function validSdp(value: unknown): value is string {
  return typeof value === "string" && value.length <= 20 * 1024 && value.startsWith("v=0")
    && /(?:^|\n)m=audio /.test(value) && !/(?:^|\n)m=(?:video|application) /.test(value);
}

async function signalCall(request: Request, resolve: ResolveChat) {
  const bytes = await readBytes(request, maxSignalBytes);
  if (!bytes) return json({ error: "La solicitud de llamada es demasiado larga." }, 413);
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(bytes.toString("utf8"));
  } catch {
    return json({ error: "Solicitud de llamada inválida." }, 400);
  }
  const { action, id, device, sdp } = data ?? {};
  if (typeof action === "string" && handoffActions.has(action)) return updateHandoff(action as ChatHandoffAction, resolve);
  if (typeof device !== "string" || !uuid.test(device)) return json({ error: "Dispositivo inválido." }, 400);
  if (action !== "start" && action !== "answer" && action !== "end") return json({ error: "Acción de llamada inválida." }, 400);
  if ((action !== "end" && !validSdp(sdp)) || (action !== "start" && (typeof id !== "string" || !uuid.test(id)))) {
    return json({ error: "Solicitud de llamada inválida." }, 400);
  }
  const access = await resolve(false);
  if (!access?.sessionId) return unavailable();
  const sessionId = access.sessionId;
  const owner = device.toLowerCase();
  if (action !== "end" && !access.advisorReady) return json({ error: "La llamada se habilita cuando el asesor acepta tu solicitud." }, 409);

  if (action === "start") {
    const result = await withTransaction(async (client) => {
      const session = await lockChat(client, access);
      if (!session) return null;
      if (!session.advisor_media_started_at) return "closed" as const;
      const { rows: [recent] } = await client.query<StoredCall & { active: boolean; throttled: boolean }>(
        `SELECT *, expires_at > NOW() AS active, updated_at > NOW() - INTERVAL '4 seconds' AS throttled
         FROM chat_calls WHERE session_id = $1 AND started_at >= $2`,
        [sessionId, session.advisor_media_started_at],
      );
      if (recent?.active) {
        if (recent.caller === access.participant && recent.caller_device === owner && recent.offer_sdp === sdp) return { id: recent.id, notify: false };
        return "busy" as const;
      }
      if (recent?.throttled) return "limited" as const;

      const { rows: [call] } = await client.query<{ id: string }>(
        `INSERT INTO chat_calls (session_id, caller, caller_device, offer_sdp, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '55 seconds')
         ON CONFLICT (session_id) DO UPDATE SET id = gen_random_uuid(), caller = EXCLUDED.caller,
           caller_device = EXCLUDED.caller_device, answer_device = NULL, offer_sdp = EXCLUDED.offer_sdp,
           answer_sdp = NULL, expires_at = EXCLUDED.expires_at, updated_at = NOW(), started_at = NOW()
         RETURNING id`,
        [sessionId, access.participant, owner, sdp],
      );
      await client.query("UPDATE sessions SET inbox_hidden = FALSE, last_interaction = NOW() WHERE id = $1", [sessionId]);
      return { id: call.id, notify: access.participant === "customer" };
    });
    if (!result) return unavailable();
    if (result === "closed") return json({ error: "La atención con el asesor terminó." }, 409);
    if (result === "busy") return json({ error: "Ya hay una llamada en esta conversación." }, 409);
    if (result === "limited") return json({ error: "Espera unos segundos para volver a llamar." }, 429);
    if (result.notify) after(async () => {
      await sendPanelPush(access.businessId, {
        title: "Llamada entrante en WhatSaaS",
        body: access.tableName ? `${access.tableName} · Abre Inbox en Vivo para contestar.` : "Abre Inbox en Vivo para contestar.",
        url: advisorInboxPath(access.businessId, sessionId),
        tag: `chat-call-${sessionId}`,
      }, 50).catch(() => console.error("[Chat] No se pudo avisar de la llamada"));
    });
    return json({ id: result.id });
  }

  if (action === "answer") {
    const result = await query(
      `UPDATE chat_calls c SET answer_sdp = $5, answer_device = $4, expires_at = NOW() + INTERVAL '1 hour', updated_at = NOW()
       WHERE session_id = $1 AND id = $2 AND caller <> $3 AND expires_at > NOW()
         AND (answer_device IS NULL OR (answer_device = $4 AND answer_sdp = $5))
         AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = c.session_id AND c.started_at >= s.advisor_media_started_at)`,
      [sessionId, id, access.participant, owner, sdp],
    );
    return result.rowCount ? json({ id }) : json({ error: "La llamada ya fue atendida o terminó." }, 409);
  }

  await query(
    `UPDATE chat_calls SET expires_at = NOW(), updated_at = NOW(), offer_sdp = '', answer_sdp = NULL
     WHERE session_id = $1 AND id = $2 AND expires_at > NOW()
       AND ((caller = $3 AND caller_device = $4) OR (caller <> $3 AND (answer_device IS NULL OR answer_device = $4)))`,
    [sessionId, id, access.participant, owner],
  );
  return json({ ok: true });
}

export async function handleChatMedia(request: Request, resolve: ResolveChat) {
  if (request.method === "GET") {
    const access = await resolve(false);
    const params = new URL(request.url).searchParams;
    const voice = params.get("voice");
    if (voice !== null) return access ? playVoice(request, access, voice) : unavailable();
    if (!access) return unavailable();
    const device = (params.get("device") ?? "").toLowerCase();
    if (params.has("ice") && uuid.test(device)) {
      return access.advisorReady ? json({ iceServers: iceServers() }) : json({ error: "La atención con el asesor aún no está activa." }, 409);
    }
    return json({ call: await readCall(access, device) });
  }

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return json({ error: "Origen inválido." }, 403);
  const mime = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (mime.startsWith("audio/")) return saveVoice(request, mime, resolve);
  if (mime === "application/json") return signalCall(request, resolve);
  return json({ error: "Formato no compatible." }, 415);
}
