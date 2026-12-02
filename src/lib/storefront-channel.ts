import type { OutboundUiMessage } from "./whatsapp";

export function isStorefrontPhone(phone: string): boolean {
  return phone.startsWith("web:");
}

export type StorefrontMessageUi = Partial<Pick<
  OutboundUiMessage, "text" | "imageUrl" | "buttons" | "list" | "ctaUrl" | "documentUrl" | "documentFilename"
>> & { receiptId?: string };

export function storefrontReply(reply: OutboundUiMessage): StorefrontMessageUi {
  const { text, imageUrl, buttons, list, ctaUrl, documentUrl, documentFilename } = reply;
  return { text, imageUrl, buttons, list, ctaUrl, documentUrl, documentFilename };
}
