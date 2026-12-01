import crypto from "crypto";

export interface WhatsAppSendConfig {
  phoneNumberId: string;
  accessToken: string;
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
  metaPayload: Record<string, unknown>;
}

const META_GRAPH_VERSION = "v21.0";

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

async function postToMeta(
  config: WhatsAppSendConfig,
  payload: Record<string, unknown>
): Promise<{ waMessageId?: string; error?: string }> {
  if (config.dryRun || !config.phoneNumberId || !config.accessToken) {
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
  const res = await postToMeta(config, metaPayload);
  return { msgType: "text", text: body, metaPayload, waMessageId: res.waMessageId };
}

export async function sendWhatsAppButtons(
  config: WhatsAppSendConfig,
  to: string,
  body: string,
  buttons: ReplyButton[],
  headerImageUrl?: string
): Promise<OutboundUiMessage & { waMessageId?: string }> {
  const safeButtons = buttons.slice(0, 3).map((b) => ({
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
  const res = await postToMeta(config, metaPayload);
  return {
    msgType: "interactive",
    text: body,
    imageUrl: headerImageUrl,
    buttons: buttons.slice(0, 3),
    metaPayload,
    waMessageId: res.waMessageId,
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
  const safeRows = rows.slice(0, 10).map((r) => ({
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
  const res = await postToMeta(config, metaPayload);
  return {
    msgType: "interactive",
    text: body,
    list: { buttonLabel, sectionTitle, rows: rows.slice(0, 10) },
    metaPayload,
    waMessageId: res.waMessageId,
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
  const res = await postToMeta(config, metaPayload);
  return {
    msgType: "interactive",
    text: body,
    ctaUrl: { label: displayText, url },
    metaPayload,
    waMessageId: res.waMessageId,
  };
}

export async function sendWhatsAppDocument(
  config: WhatsAppSendConfig,
  to: string,
  caption: string,
  documentUrl: string,
  filename: string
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
  const res = await postToMeta(config, metaPayload);
  return {
    msgType: "document",
    text: caption,
    documentUrl,
    documentFilename: filename,
    metaPayload,
    waMessageId: res.waMessageId,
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
  const res = await postToMeta(config, metaPayload);
  return {
    msgType: "image",
    text: caption,
    imageUrl,
    metaPayload,
    waMessageId: res.waMessageId,
  };
}
