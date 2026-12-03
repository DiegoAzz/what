export const maxOrderObservationsLength = 300;
export const invalidOrderObservations = `Escribe una observación de hasta ${maxOrderObservationsLength} caracteres.`;

// null means the customer left the field blank. undefined means it was invalid.
export function parseOrderObservations(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const note = value.replace(/\r\n?/g, "\n").trim();
  if (note.length > maxOrderObservationsLength || /[\p{Cc}]/u.test(note.replace(/[\n\t]/g, ""))) return undefined;
  return note || null;
}
