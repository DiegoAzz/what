import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { tableChatPrefix } from "./storefront-channel";

export const tableChatCookie = "table_chat";

export function readTableChatToken(request: NextRequest) {
  const token = request.cookies.get(tableChatCookie)?.value;
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export function tableChatPhone(tableId: string, token: string) {
  const digest = createHash("sha256").update(`${tableId}:${token}`).digest("hex");
  return `${tableChatPrefix}${tableId}:${digest}`;
}
