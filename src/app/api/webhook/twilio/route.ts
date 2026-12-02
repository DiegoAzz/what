import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { BusinessRow, processInboundMessage } from "@/lib/funnel";

export async function GET() {
  return NextResponse.json({ ok: true, provider: "twilio" });
}

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    const params = new URLSearchParams(raw);

    const accountSid = (params.get("AccountSid") || "").trim();
    const fromRaw = (params.get("From") || "").trim();
    const toRaw = (params.get("To") || "").trim();
    const rawBodyText = params.get("Body") || "";
    const numMedia = Number(params.get("NumMedia") || "0");
    const mediaUrl0 = params.get("MediaUrl0") || "";
    const bodyText =
      numMedia > 0 || mediaUrl0
        ? `📸 [Archivo / Comprobante adjunto${mediaUrl0 ? `: ${mediaUrl0}` : ""}]${rawBodyText ? ` — ${rawBodyText}` : ""}`
        : rawBodyText;
    const profileName = params.get("ProfileName") || undefined;
    const messageSid = params.get("MessageSid") || undefined;
    const buttonPayload = params.get("ButtonPayload") || undefined;
    const listId = params.get("ListId") || undefined;
    const latStr = params.get("Latitude");
    const lngStr = params.get("Longitude");
    const addressStr = params.get("Address") || params.get("Label") || undefined;

    const toDigits = toRaw.replace(/^whatsapp:/i, "").replace(/[^0-9]/g, "");
    const fromDigits = fromRaw.replace(/^whatsapp:/i, "").replace(/[^0-9]/g, "");

    if (!toDigits || !fromDigits) {
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      });
    }

    const bizRes = await query<BusinessRow>(
      `SELECT * FROM businesses
       WHERE messaging_provider = 'twilio'
         AND regexp_replace(COALESCE(twilio_whatsapp_from, ''), '[^0-9]', '', 'g') = $1
       LIMIT 1`,
      [toDigits]
    );

    if (bizRes.rowCount === 0) {
      console.warn("[Twilio Webhook] No business matched To:", toRaw);
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      });
    }

    const business = bizRes.rows[0];
    if (business.twilio_account_sid && accountSid && business.twilio_account_sid !== accountSid) {
      return NextResponse.json({ error: "AccountSid mismatch" }, { status: 401 });
    }

    const lat = latStr !== null ? Number(latStr) : NaN;
    const lng = lngStr !== null ? Number(lngStr) : NaN;
    const location =
      !Number.isNaN(lat) && !Number.isNaN(lng)
        ? { lat, lng, address: addressStr }
        : undefined;

    await processInboundMessage(business, {
      fromPhone: fromDigits,
      contactName: profileName,
      textBody: bodyText,
      interactiveId: listId || buttonPayload || undefined,
      location,
      waMessageId: messageSid,
      dryRun: false,
    });

    return new NextResponse("<Response></Response>", {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    });
  } catch (err) {
    console.error("[Twilio Webhook Error]", err);
    return new NextResponse("<Response></Response>", {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    });
  }
}
