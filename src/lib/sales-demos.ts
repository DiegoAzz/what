export const salesDemoProfiles = [
  { id: "barberia", label: "Barbería y turnos", physical: false, digital: false, appointments: true },
  { id: "fisicos", label: "Productos físicos y domicilios", physical: true, digital: false, appointments: false },
  { id: "digitales", label: "Productos digitales", physical: false, digital: true, appointments: false },
  { id: "fisicos-digitales", label: "Productos físicos y digitales", physical: true, digital: true, appointments: false },
  { id: "barberia-fisicos", label: "Turnos y productos físicos", physical: true, digital: false, appointments: true },
  { id: "barberia-digitales", label: "Turnos y productos digitales", physical: false, digital: true, appointments: true },
  { id: "completo", label: "Todos los módulos", physical: true, digital: true, appointments: true },
] as const;

export type SalesDemoProfile = (typeof salesDemoProfiles)[number]["id"];
export type SalesDemo = { id: string; name: string; slug: string; profile: SalesDemoProfile; expiresAt: string; active: boolean; suspended: boolean };
export const maxSalesDemoDays = 365;

export function salesDemoPath(slug: string) {
  return `/prueba/${encodeURIComponent(slug)}`;
}

export function salesDemoExpiration(value: string) {
  return new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" }).format(new Date(value));
}
