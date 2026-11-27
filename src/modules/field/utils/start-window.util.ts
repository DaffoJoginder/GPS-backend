const BEFORE_MS = 30 * 60 * 1000;
const AFTER_MS = 60 * 60 * 1000;

/** FLD-04 — start is allowed from 30 min before to 60 min after planned start. */
export function canStartWithoutApproval(plannedStart: Date | null | undefined, now = new Date()): boolean {
  if (!plannedStart) return true;
  const t = now.getTime();
  return t >= plannedStart.getTime() - BEFORE_MS && t <= plannedStart.getTime() + AFTER_MS;
}
