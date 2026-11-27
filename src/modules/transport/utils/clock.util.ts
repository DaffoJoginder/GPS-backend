/** Calendar date `yyyy-mm-dd` in a school timezone. */
export function calendarDateInTimeZone(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addCalendarDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function weekdayOfIsoDate(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00`).getDay();
}

/** Interpret a wall-clock time on a calendar date in the school timezone. */
export function wallTimeToDate(isoDate: string, hhmm: string, timeZone: string): Date {
  if (timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta') {
    return new Date(`${isoDate}T${hhmm}:00+05:30`);
  }
  return new Date(`${isoDate}T${hhmm}:00Z`);
}

export function addMinutesToHhmm(hhmm: string, delta: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + delta));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function localHourMinute(now: Date, timeZone: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  return {
    hour: Number(parts.find((p) => p.type === 'hour')?.value ?? 0),
    minute: Number(parts.find((p) => p.type === 'minute')?.value ?? 0),
  };
}
