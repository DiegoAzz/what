export const voiceNoteLimit = 2 * 1024 * 1024;
export const voiceNoteSeconds = 60;

export type ChatParticipant = "customer" | "human";

export type ChatCall = {
  id: string;
  caller: ChatParticipant;
  status: "ringing" | "answered";
  owned: boolean;
  offer?: string;
  answer?: string;
};

export function voiceNoteUrl(endpoint: string, messageId: string) {
  const separator = endpoint.includes("?") ? "&" : "?";
  return `${endpoint}${separator}voice=${encodeURIComponent(messageId)}`;
}


export type ChatHandoffAction = "handoff-request" | "handoff-accept" | "handoff-decline" | "handoff-end";

export async function changeChatHandoff(endpoint: string, action: ChatHandoffAction) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "No se pudo actualizar la atención.");
  }
}
