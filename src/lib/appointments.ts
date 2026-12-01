import { query } from "./db";
import { getBogotaNow } from "./geo";

export interface AppointmentScheduleConfig {
  work_start_hour?: number;
  work_end_hour?: number;
  slot_interval_minutes?: number;
  work_days?: string;
  appointment_mode?: "queue" | "slots";
  shop_status?: "open" | "lunch" | "paused" | "closed";
  lunch_enabled?: boolean;
  lunch_start?: string | null;
  lunch_end?: string | null;
  closed_dates?: string | null;
  same_day_only?: boolean;
  barbers_count?: number;
}

export interface QueueItemRow {
  id: string;
  turn_number: number;
  customer_name: string;
  customer_phone: string;
  appointment_time: string;
  status: string;
  source?: string;
  service_name: string;
  duration_minutes: number;
}

export interface QueueWaitingEntry extends QueueItemRow {
  ahead: number;
  estimatedWaitMin: number;
  estimatedTime: string;
}

export function parseClosedDates(raw?: string | null): Set<string> {
  if (!raw) return new Set();
  const matches = raw.match(/\d{4}-\d{2}-\d{2}/g) || [];
  return new Set(matches);
}

export function parseTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function isCurrentlyInLunch(cfg: AppointmentScheduleConfig): boolean {
  if (cfg.shop_status === "lunch") return true;
  if (!cfg.lunch_enabled) return false;
  const { minutesNow } = getBogotaNow();
  const start = parseTimeToMinutes(cfg.lunch_start) ?? 12 * 60 + 30;
  const end = parseTimeToMinutes(cfg.lunch_end) ?? 13 * 60 + 30;
  return minutesNow >= start && minutesNow < end;
}

export function getEffectiveShopStatus(cfg: AppointmentScheduleConfig): {
  status: "open" | "lunch" | "paused" | "closed";
  label: string;
  emoji: string;
} {
  const manual = cfg.shop_status || "open";
  if (manual === "closed") return { status: "closed", label: "Cerrado hoy", emoji: "🔴" };
  if (manual === "paused") return { status: "paused", label: "En pausa temporal", emoji: "⏸️" };
  if (manual === "lunch" || isCurrentlyInLunch(cfg)) {
    return { status: "lunch", label: "En horario de almuerzo", emoji: "🍽️" };
  }
  return { status: "open", label: "Abierto · Atendiendo", emoji: "🟢" };
}

export function getNextWorkDaysForBusiness(
  cfg: AppointmentScheduleConfig,
  count = 7
): Array<{ dateStr: string; label: string; isToday: boolean }> {
  const allowed = new Set(
    (cfg.work_days || "1,2,3,4,5,6")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n))
  );
  const closedSet = parseClosedDates(cfg.closed_dates);
  const { dateStr: todayBogota, minutesNow } = getBogotaNow();
  const [y, m, d] = todayBogota.split("-").map(Number);
  const baseDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const closingMin = Math.min(23, Number(cfg.work_end_hour ?? 18)) * 60;
  const maxOffsets = cfg.same_day_only ? 1 : 30;

  const dayNames = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const monthNames = [
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic",
  ];

  const results: Array<{ dateStr: string; label: string; isToday: boolean }> = [];
  for (let offset = 0; offset < maxOffsets && results.length < count; offset++) {
    const dt = new Date(baseDate.getTime() + offset * 86400000);
    const dow = dt.getUTCDay();
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    const ds = `${yyyy}-${mm}-${dd}`;

    if (!allowed.has(dow)) continue;
    if (closedSet.has(ds)) continue;
    if (offset === 0 && (cfg.shop_status === "closed" || minutesNow >= closingMin)) continue;

    const prefix = offset === 0 ? "Hoy · " : offset === 1 ? "Mañana · " : "";
    results.push({
      dateStr: ds,
      label: `${prefix}${dayNames[dow]} ${dd} ${monthNames[dt.getUTCMonth()]}`,
      isToday: offset === 0,
    });
  }
  return results;
}

export async function getAvailableTimeSlots(
  businessId: string,
  cfg: AppointmentScheduleConfig,
  dateStr: string
): Promise<string[]> {
  const startMin = Math.max(0, Number(cfg.work_start_hour ?? 9)) * 60;
  const endMin = Math.min(23, Number(cfg.work_end_hour ?? 18)) * 60;
  const step = Math.max(15, Number(cfg.slot_interval_minutes ?? 60));

  const lunchStart = cfg.lunch_enabled ? parseTimeToMinutes(cfg.lunch_start) : null;
  const lunchEnd = cfg.lunch_enabled ? parseTimeToMinutes(cfg.lunch_end) : null;

  const barbersCount = Math.max(1, Number(cfg.barbers_count ?? 1));
  const bookedRes = await query<{ appointment_time: string }>(
    `SELECT appointment_time FROM appointments
     WHERE business_id = $1 AND appointment_date = $2 AND status NOT IN ('cancelled', 'absent')`,
    [businessId, dateStr]
  );
  const bookedCounts = new Map<string, number>();
  for (const r of bookedRes.rows) {
    bookedCounts.set(r.appointment_time, (bookedCounts.get(r.appointment_time) || 0) + 1);
  }
  const { dateStr: todayBogota, minutesNow } = getBogotaNow();

  const slots: string[] = [];
  for (let m = startMin; m < endMin; m += step) {
    if (dateStr === todayBogota && m <= minutesNow + 10) continue;
    if (lunchStart !== null && lunchEnd !== null && m >= lunchStart && m < lunchEnd) continue;
    const t = formatMinutesToHHMM(m);
    if ((bookedCounts.get(t) || 0) < barbersCount) slots.push(t);
    if (slots.length >= 10) break;
  }
  return slots;
}

export async function getQueueForDate(
  businessId: string,
  cfg: AppointmentScheduleConfig,
  dateStr: string
): Promise<{
  current: QueueItemRow | null;
  servingList: QueueItemRow[];
  waiting: QueueWaitingEntry[];
  nextWaitMin: number;
  nextEstimatedTime: string;
}> {
  const res = await query<QueueItemRow>(
    `SELECT a.id, a.turn_number, a.customer_name, a.customer_phone, a.appointment_time,
            a.status, COALESCE(a.source, 'whatsapp') AS source,
            s.name AS service_name, COALESCE(s.duration_minutes, 30) AS duration_minutes
     FROM appointments a
     JOIN services s ON s.id = a.service_id
     WHERE a.business_id = $1
       AND a.appointment_date = $2
       AND a.status IN ('serving', 'confirmed')
     ORDER BY CASE WHEN a.status = 'serving' THEN 0 ELSE 1 END, a.turn_number ASC, a.created_at ASC`,
    [businessId, dateStr]
  );

  const servingList = res.rows.filter((r) => r.status === "serving");
  const current = servingList[0] || null;
  const rawWaiting = res.rows.filter((r) => r.status === "confirmed");

  const { dateStr: todayBogota, minutesNow } = getBogotaNow();
  const openMin = Math.max(0, Number(cfg.work_start_hour ?? 9)) * 60;
  const baseMin = dateStr === todayBogota ? Math.max(minutesNow, openMin) : openMin;

  const lunchStart = cfg.lunch_enabled ? parseTimeToMinutes(cfg.lunch_start) : null;
  const lunchEnd = cfg.lunch_enabled ? parseTimeToMinutes(cfg.lunch_end) : null;

  const adjustForLunch = (minuteMark: number): number => {
    if (lunchStart !== null && lunchEnd !== null && lunchEnd > lunchStart) {
      if (minuteMark >= lunchStart && minuteMark < lunchEnd) {
        return lunchEnd;
      }
    }
    return minuteMark;
  };

  const chairsCount = Math.max(1, Number(cfg.barbers_count ?? 1));
  const chairAvailMin: number[] = [];
  for (let i = 0; i < chairsCount; i++) {
    const activeTurn = servingList[i];
    if (activeTurn) {
      const remaining = Math.max(10, Math.ceil((activeTurn.duration_minutes || 30) * 0.5));
      chairAvailMin.push(adjustForLunch(baseMin + remaining));
    } else {
      chairAvailMin.push(adjustForLunch(baseMin));
    }
  }

  const pickEarliestChair = (): number => {
    let minIdx = 0;
    for (let i = 1; i < chairAvailMin.length; i++) {
      if (chairAvailMin[i] < chairAvailMin[minIdx]) minIdx = i;
    }
    return minIdx;
  };

  const waiting: QueueWaitingEntry[] = rawWaiting.map((item, index) => {
    const chairIdx = pickEarliestChair();
    const availMin = chairAvailMin[chairIdx];
    const waitMin = Math.max(0, availMin - baseMin);
    const estTime = `~${formatMinutesToHHMM(availMin)}`;
    const entry: QueueWaitingEntry = {
      ...item,
      ahead: index + servingList.length,
      estimatedWaitMin: waitMin,
      estimatedTime: estTime,
    };
    chairAvailMin[chairIdx] = adjustForLunch(availMin + (item.duration_minutes || 30));
    return entry;
  });

  const nextIdx = pickEarliestChair();
  const nextWaitMin = Math.max(0, chairAvailMin[nextIdx] - baseMin);
  const nextEstimatedTime = `~${formatMinutesToHHMM(chairAvailMin[nextIdx])}`;

  return { current, servingList, waiting, nextWaitMin, nextEstimatedTime };
}
