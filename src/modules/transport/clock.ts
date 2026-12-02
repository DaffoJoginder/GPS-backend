// Calendar and wall-clock helpers for schedules. Dates are 'YYYY-MM-DD'
// strings, times 'HH:MM'; a site's schedule is wall-clock time in its IANA
// time zone and is converted to UTC instants here (the old code treated
// every zone except Asia/Kolkata as UTC).

const DAY_MS = 86_400_000;

/** The calendar date at `now` in `timeZone`. */
export function dateInZone(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * Today in `timeZone` (an organisation's or site's zone), falling back to UTC
 * when the zone is missing or unknown. The one rule for "today" everywhere.
 */
export function todayInZone(
  timeZone: string | null | undefined,
  now: Date = new Date(),
): string {
  return dateInZone(now, timeZone && isKnownZone(timeZone) ? timeZone : "UTC");
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}

/** 0 = Sunday … 6 = Saturday, independent of the process time zone. */
export function weekday(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (IST → 330). */
function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/**
 * The UTC instant of wall-clock `hhmm` on `isoDate` in `timeZone`. Two
 * passes settle the offset across a DST change; a time skipped by a DST jump
 * lands just after it.
 */
export function wallTimeToInstant(
  isoDate: string,
  hhmm: string,
  timeZone: string,
): Date {
  const naive = Date.parse(`${isoDate}T${hhmm}:00Z`);
  let instant = naive - offsetMinutes(new Date(naive), timeZone) * 60_000;
  instant = naive - offsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant);
}

/** Whether `timeZone` is a zone this runtime knows (bad stored zones fall back). */
export function isKnownZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}
