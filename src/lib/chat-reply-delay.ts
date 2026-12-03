export function chatReplyDelay(text: string) {
  return Math.min(2200, Math.max(1050, 750 + text.length * 6));
}
