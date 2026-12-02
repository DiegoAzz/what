export const invoiceDetailFields = [
  { key: "legalName", label: "Razón social o nombre legal", maxLength: 120, type: "text" },
  { key: "taxId", label: "NIT o identificación fiscal", maxLength: 32, type: "text" },
  { key: "address", label: "Dirección fiscal", maxLength: 160, type: "text" },
  { key: "city", label: "Ciudad o municipio", maxLength: 80, type: "text" },
  { key: "phone", label: "Teléfono del negocio", maxLength: 40, type: "tel" },
  { key: "email", label: "Correo del negocio", maxLength: 120, type: "email" },
  { key: "taxResponsibilities", label: "Responsabilidades tributarias según el RUT", maxLength: 160, type: "text" },
] as const;

export type InvoiceDetails = Partial<Record<(typeof invoiceDetailFields)[number]["key"], string>>;

export function readInvoiceDetails(input: unknown): InvoiceDetails | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;

  const details: InvoiceDetails = {};
  for (const { key, maxLength } of invoiceDetailFields) {
    const field: unknown = Reflect.get(input, key);
    if (field === undefined) continue;
    if (typeof field !== "string" || field.includes("\0")) return null;
    const value = field.trim();
    if (!value) continue;
    if (value.length > maxLength || (key === "email" && !/^[^\s@]+@[^\s@]+$/.test(value))) return null;
    details[key] = value;
  }
  return details;
}
