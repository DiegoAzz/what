export const reservationEvents = {
  meal: "Reserva de mesa",
  birthday: "Cumpleaños",
  event: "Otro evento",
} as const;

export const reservationStatuses = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  declined: "Rechazada",
  cancelled: "Cancelada",
  completed: "Atendida",
} as const;

export type ReservationEvent = keyof typeof reservationEvents;
export type ReservationStatus = keyof typeof reservationStatuses;

export type PublicTableReservation = {
  id: string;
  status: ReservationStatus;
  event_type: ReservationEvent;
  starts_at: string;
  ends_at: string | null;
  party_size: number;
};

export type TableReservation = PublicTableReservation & {
  contact_name: string;
  contact_phone: string;
  notes: string;
  tables: { id: string; name: string }[];
};

export const reservationDate = new Intl.DateTimeFormat("es-CO", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota",
});

export function readReservationStart(date: unknown, time: unknown) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const calendarDate = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== date) return null;
  return new Date(`${date}T${time}:00-05:00`);
}
