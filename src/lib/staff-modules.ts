export const staffModules = {
  waiter: { label: "Mesero", href: "/mesero" },
  kitchen: { label: "Cocina", href: "/cocina" },
  driver: { label: "Domiciliario", href: "/domiciliario" },
} as const;

export type StaffModule = keyof typeof staffModules;

export function isStaffModule(value: unknown): value is StaffModule {
  return typeof value === "string" && Object.hasOwn(staffModules, value);
}
