import crypto from "crypto";
import { isStorefrontPhone } from "./storefront-channel";

export interface WhatsAppSendConfig {
  provider?: "meta" | "twilio";
  phoneNumberId: string;
  accessToken: string;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioWhatsappFrom?: string;
  dryRun?: boolean;
}

export interface ReplyButton {
  id: string;
  title: string;
}

export interface ListRow {
  id: string;
  title: string;
  description?: string;
}

export interface OutboundUiMessage {
  msgType: "text" | "interactive" | "document" | "image";
  text: string;
  imageUrl?: string;
  buttons?: ReplyButton[];
  list?: {
    buttonLabel: string;
    sectionTitle: string;
    rows: ListRow[];
  };
  ctaUrl?: {
    label: string;
    url: string;
  };
  documentUrl?: string;
  documentFilename?: string;
  sendError?: string;
  metaPayload: Record<string, unknown>;
}

const META_GRAPH_VERSION = "v21.0";

export function normalizeTwilioWhatsApp(raw: string): string {
  const digits = raw.replace(/^whatsapp:/i, "").replace(/[^0-9]/g, "");
  return digits ? `whatsapp:+${digits}` : "";
}

export function buildWhatsAppConfig(
  business: {
    messaging_provider?: string | null;
    phone_number_id?: string | null;
    access_token?: string | null;
    twilio_account_sid?: string | null;
    twilio_auth_token?: string | null;
    twilio_whatsapp_from?: string | null;
  },
  dryRunOverride?: boolean
): WhatsAppSendConfig {
  const provider: "meta" | "twilio" =
    business.messaging_provider === "twilio" ? "twilio" : "meta";
  const hasCreds =
    provider === "twilio"
      ? Boolean(
          business.twilio_account_sid &&
            business.twilio_auth_token &&
            business.twilio_whatsapp_from
        )
      : Boolean(business.phone_number_id && business.access_token);

  return {
    provider,
    phoneNumberId: business.phone_number_id || "",
    accessToken: business.access_token || "",
    twilioAccountSid: business.twilio_account_sid || "",
    twilioAuthToken: business.twilio_auth_token || "",
    twilioWhatsappFrom: business.twilio_whatsapp_from || "",
    dryRun: Boolean(dryRunOverride) || !hasCreds,
  };
}

export function verifyMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) return true; // Si no se configuró App Secret, no bloquea en fase inicial
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const expected = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");
  const actual = signatureHeader.slice(7);

  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

async function postToTwilio(
  config: WhatsAppSendConfig,
  to: string,
  opts: { body: string; mediaUrl?: string; mediaOnly?: boolean }
): Promise<{ waMessageId?: string; error?: string }> {
  const sid = config.twilioAccountSid || "";
  const token = config.twilioAuthToken || "";
  const from = normalizeTwilioWhatsApp(config.twilioWhatsappFrom || "");
  const toAddr = normalizeTwilioWhatsApp(to);

  if (config.dryRun || isStorefrontPhone(to) || !sid || !token || !from || !toAddr) {
    return { waMessageId: `sim_${Date.now()}` };
  }

  const form = new URLSearchParams();
  form.set("From", from);
  form.set("To", toAddr);
  if (!opts.mediaOnly) form.set("Body", opts.body.slice(0, 1580));
  if (opts.mediaUrl && opts.mediaUrl.startsWith("https://")) {
    form.set("MediaUrl", opts.mediaUrl);
  }
  if (opts.mediaOnly && !form.has("MediaUrl")) return { error: "El archivo requiere una URL HTTPS." };

  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error("[Twilio WhatsApp API Error]", res.status, data);
      if (!opts.mediaOnly && form.has("MediaUrl")) {
        // Reintentar sin MediaUrl por si Twilio rechazó la URL o certificado SSL de la imagen
        form.delete("MediaUrl");
        const retryRes = await fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        });
        const retryData = await retryRes.json();
        if (retryRes.ok) return { waMessageId: retryData?.sid };
      }
      return { error: data?.message || `HTTP ${res.status}` };
    }
    return { waMessageId: data?.sid };
  } catch (err) {
    console.error("[Twilio Network Error]", err);
    return { error: err instanceof Error ? err.message : "Network error" };
  }
}

async function postToMeta(
  config: WhatsAppSendConfig,
  payload: Record<string, unknown>
): Promise<{ waMessageId?: string; error?: string }> {
  if (config.dryRun || isStorefrontPhone(String(payload.to ?? "")) || !config.phoneNumberId || !config.accessToken) {
    return { waMessageId: `sim_${Date.now()}` };
  }

  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${config.phoneNumberId}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const data = await res.json();
    if (!res.ok) {
      console.error("[WhatsApp Cloud API Error]", res.status, data);
      return { error: data?.error?.message || `HTTP ${res.status}` };
    }
    return { waMessageId: data?.messages?.[0]?.id };
  } catch (err) {
    console.error("[WhatsApp Network Error]", err);
    return { error: err instanceof Error ? err.message : "Network error" };
  }
}

/**
 * Best-effort WhatsApp read receipt + typing indicator before sending a reply.
 */
export async function sendWhatsAppTypingIndicator(
  config: WhatsAppSendConfig,
  incomingWaMessageId?: string
): Promise<void> {
  if (config.dryRun || !incomingWaMessageId) return;
  try {
    if (config.provider === "twilio") {
      const sid = config.twilioAccountSid || "";
      const token = config.twilioAuthToken || "";
      if (!sid || !token) return;
      const auth = Buffer.from(`${sid}:${token}`).toString("base64");
      await fetch("https://messaging.twilio.com/v3/Indicators/Typing.json", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ channel: "WHATSAPP", messageId: incomingWaMessageId }),
        signal: AbortSignal.timeout(2500),
      });
      return;
    }

    if (!config.phoneNumberId || !config.accessToken) return;
    await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${config.phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: incomingWaMessageId,
        typing_indicator: { type: "text" },
      }),
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    // Non-blocking best-effort indicator
  }
}

export async function sendWhatsAppText(
  config: WhatsAppSendConfig,
  to: string,
  body: string
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { preview_url: false, body },
  };
  const res =
    config.provider === "twilio"
      ? await postToTwilio(config, to, { body })
      : await postToMeta(config, metaPayload);
  return { msgType: "text", text: body, metaPayload, waMessageId: res.waMessageId, sendError: res.error };
}

const KEYCAP_NUMS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
function keycap(idx: number): string {
  return KEYCAP_NUMS[idx] || `*${idx + 1}.*`;
}

export async function sendWhatsAppButtons(
  config: WhatsAppSendConfig,
  to: string,
  body: string,
  buttons: ReplyButton[],
  headerImageUrl?: string
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const sliced = buttons.slice(0, 3);
  const safeButtons = sliced.map((b) => ({
    type: "reply",
    reply: { id: b.id, title: b.title.slice(0, 20) },
  }));

  const interactive: Record<string, unknown> = {
    type: "button",
    body: { text: body.slice(0, 1024) },
    action: { buttons: safeButtons },
  };
  if (headerImageUrl) {
    interactive.header = { type: "image", image: { link: headerImageUrl } };
  }

  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive,
  };

  let res: { waMessageId?: string; error?: string };
  if (config.provider === "twilio") {
    const numbered = sliced.map((b, i) => `${keycap(i)} ${b.title}`).join("\n");
    const twilioBody = `${body}\n\n👇 *Responde con el número de tu opción:*\n\n${numbered}`;
    res = await postToTwilio(config, to, { body: twilioBody, mediaUrl: headerImageUrl });
  } else {
    res = await postToMeta(config, metaPayload);
  }

  return {
    msgType: "interactive",
    text: body,
    imageUrl: headerImageUrl,
    buttons: sliced,
    metaPayload,
    waMessageId: res.waMessageId,
    sendError: res.error,
  };
}

export async function sendWhatsAppList(
  config: WhatsAppSendConfig,
  to: string,
  body: string,
  buttonLabel: string,
  sectionTitle: string,
  rows: ListRow[]
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const sliced = rows.slice(0, 10);
  const safeRows = sliced.map((r) => ({
    id: r.id,
    title: r.title.slice(0, 24),
    description: (r.description || "").slice(0, 72),
  }));

  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body.slice(0, 1024) },
      action: {
        button: buttonLabel.slice(0, 20),
        sections: [{ title: sectionTitle.slice(0, 24), rows: safeRows }],
      },
    },
  };

  let res: { waMessageId?: string; error?: string };
  if (config.provider === "twilio") {
    const numbered = sliced
      .map((r, i) => `${keycap(i)} *${r.title}*${r.description ? `\n     ✅ ${r.description}` : ""}`)
      .join("\n");
    const twilioBody = `${body}\n\n📋 *${sectionTitle}* _(responde con el número)_\n\n${numbered}`;
    res = await postToTwilio(config, to, { body: twilioBody });
  } else {
    res = await postToMeta(config, metaPayload);
  }

  return {
    msgType: "interactive",
    text: body,
    list: { buttonLabel, sectionTitle, rows: sliced },
    metaPayload,
    waMessageId: res.waMessageId,
    sendError: res.error,
  };
}

export async function sendWhatsAppCtaUrl(
  config: WhatsAppSendConfig,
  to: string,
  body: string,
  displayText: string,
  url: string
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: { text: body.slice(0, 1024) },
      action: {
        name: "cta_url",
        parameters: {
          display_text: displayText.slice(0, 20),
          url,
        },
      },
    },
  };
  const res =
    config.provider === "twilio"
      ? await postToTwilio(config, to, { body: `${body}\n\n👉 ${displayText}: ${url}` })
      : await postToMeta(config, metaPayload);
  return {
    msgType: "interactive",
    text: body,
    ctaUrl: { label: displayText, url },
    metaPayload,
    waMessageId: res.waMessageId,
    sendError: res.error,
  };
}

export async function sendWhatsAppDocument(
  config: WhatsAppSendConfig,
  to: string,
  caption: string,
  documentUrl: string,
  filename: string,
  mediaOnly = false,
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "document",
    document: {
      link: documentUrl,
      caption: caption.slice(0, 1024),
      filename,
    },
  };
  const res =
    config.provider === "twilio"
      ? await postToTwilio(config, to, {
          body: `${caption}\n📄 ${documentUrl}`,
          mediaUrl: documentUrl,
          mediaOnly,
        })
      : await postToMeta(config, metaPayload);
  return {
    msgType: "document",
    text: caption,
    documentUrl,
    documentFilename: filename,
    metaPayload,
    waMessageId: res.waMessageId,
    sendError: res.error,
  };
}

export async function sendWhatsAppImage(
  config: WhatsAppSendConfig,
  to: string,
  caption: string,
  imageUrl: string
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "image",
    image: {
      link: imageUrl,
      caption: caption.slice(0, 1024),
    },
  };
  const res =
    config.provider === "twilio"
      ? await postToTwilio(config, to, { body: caption, mediaUrl: imageUrl })
      : await postToMeta(config, metaPayload);
  return {
    msgType: "image",
    text: caption,
    imageUrl,
    metaPayload,
    waMessageId: res.waMessageId,
  };
}
