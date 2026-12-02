import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { BusinessRow, processInboundMessage } from "@/lib/funnel";
import { verifyMetaSignature } from "@/lib/whatsapp";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode !== "subscribe" || !token || !challenge) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  const globalToken = process.env.META_VERIFY_TOKEN || "what_appzplay_verify_2026";
  if (token === globalToken) {
    return new NextResponse(challenge, { status: 200 });
  }

  // También permitir verify_token específico de algún negocio
  try {
    const res = await query("SELECT id FROM businesses WHERE verify_token = $1 LIMIT 1", [token]);
    if (res.rowCount && res.rowCount > 0) {
      return new NextResponse(challenge, { status: 200 });
    }
  } catch (err) {
    console.error("[Webhook Verify DB Error]", err);
  }

  return new NextResponse("Invalid verify token", { status: 403 });
}

interface MetaWebhookBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: Array<{
          id?: string;
          from?: string;
          type?: string;
          text?: { body?: string };
          image?: { caption?: string };
          document?: { filename?: string; caption?: string };
          location?: {
            latitude?: number;
            longitude?: number;
            name?: string;
            address?: string;
          };
          interactive?: {
            type?: string;
            button_reply?: { id?: string; title?: string };
            list_reply?: { id?: string; title?: string };
          };
        }>;
      };
    }>;
  }>;
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const sig = request.headers.get("x-hub-signature-256");

  if (!verifyMetaSignature(rawBody, sig)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: MetaWebhookBody;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Procesar mensajes recibidos
  try {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        const phoneNumberId = value?.metadata?.phone_number_id;
        if (!phoneNumberId || !value?.messages?.length) continue;

        const bizRes = await query<BusinessRow>(
          "SELECT * FROM businesses WHERE phone_number_id = $1 LIMIT 1",
          [phoneNumberId]
        );
        if (bizRes.rowCount === 0) continue;

        const business = bizRes.rows[0];
        const contactName = value.contacts?.[0]?.profile?.name;

        for (const msg of value.messages) {
          if (!msg.from) continue;

          let textBody = msg.text?.body;
          let interactiveId: string | undefined;
          let location: { lat: number; lng: number; address?: string } | undefined;

          if (msg.type === "interactive") {
            if (msg.interactive?.button_reply) {
              interactiveId = msg.interactive.button_reply.id;
              textBody = msg.interactive.button_reply.title;
            } else if (msg.interactive?.list_reply) {
              interactiveId = msg.interactive.list_reply.id;
              textBody = msg.interactive.list_reply.title;
            }
          } else if (msg.type === "image") {
            const cap = msg.image?.caption ? ` — ${msg.image.caption}` : "";
            textBody = `📸 [Imagen / Comprobante adjunto]${cap}`;
          } else if (msg.type === "document") {
            const fname = msg.document?.filename || "archivo";
            const cap = msg.document?.caption ? ` — ${msg.document.caption}` : "";
            textBody = `📎 [Documento adjunto: ${fname}]${cap}`;
          } else if (
            msg.type === "location" &&
            msg.location?.latitude !== undefined &&
            msg.location?.longitude !== undefined
          ) {
            location = {
              lat: Number(msg.location.latitude),
              lng: Number(msg.location.longitude),
              address: msg.location.address || msg.location.name,
            };
          }

          await processInboundMessage(business, {
            fromPhone: msg.from,
            contactName,
            textBody,
            interactiveId,
            location,
            waMessageId: msg.id,
          });
        }
      }
    }
  } catch (err) {
    console.error("[Webhook Process Error]", err);
  }

  // Meta espera 200 OK siempre que reciba el evento para no reintentar indefinidamente
  return NextResponse.json({ received: true }, { status: 200 });
}
