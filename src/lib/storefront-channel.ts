import type { OutboundUiMessage } from "./whatsapp";
import type { StorefrontCatalogView } from "./storefront-catalog";

export const tableChatPrefix = "web:mesa-chat:";

export function isTableChatPhone(phone: string): boolean {
  return phone.startsWith(tableChatPrefix);
}

export type TableChatMessage = {
  id: string;
  sender: "customer" | "human";
  content: string;
  msg_type: string;
  created_at: string;
};

export function isStorefrontPhone(phone: string): boolean {
  return phone.startsWith("web:");
}

export function storefrontCheckoutAction(action?: string) {
  return action === "CARRITO_CONFIRMAR" || action === "COMPRAR_AHORA" || Boolean(action?.startsWith("REVISION_ENVIAR_"));
}

export type StorefrontMessageUi = Partial<Pick<
  OutboundUiMessage, "text" | "imageUrl" | "buttons" | "list" | "ctaUrl" | "documentUrl" | "documentFilename"
>> & { receiptId?: string; catalog?: StorefrontCatalogView };

export type StorefrontCatalogPhoto = {
  imageUrl: string | null;
  fallbackUrl: string | null;
};

export function storefrontReply(reply: OutboundUiMessage): StorefrontMessageUi {
  const { text, imageUrl, buttons, list, ctaUrl, documentUrl, documentFilename } = reply;
  return { text, imageUrl, buttons, list, ctaUrl, documentUrl, documentFilename };
}
