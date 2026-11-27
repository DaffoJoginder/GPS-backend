const AUTO_START_WINDOW_MIN = 30;
const AUTO_START_SPEED_KMPH = 5;
const AUTO_END_GRACE_HOURS = 2;
const STOP_ARRIVAL_SPEED_KMPH = 5;
const STOP_ARRIVAL_DWELL_SECONDS = 15;
const MISSED_TRIP_GRACE_MINUTES = 60;

/** TRN-06 — auto-start when the vehicle moves within 30 min of the planned start. */
export function shouldAutoStart(plannedStart: Date, now: Date, speedKmph: number): boolean {
  const minutesUntilStart = (plannedStart.getTime() - now.getTime()) / 60_000;
  return minutesUntilStart <= AUTO_START_WINDOW_MIN && speedKmph > AUTO_START_SPEED_KMPH;
}

/** TRN-06 — auto-end 2h after planned end if the trip is still IN_PROGRESS. */
export function shouldAutoEndOnTimeout(plannedEnd: Date, now: Date): boolean {
  return now.getTime() - plannedEnd.getTime() >= AUTO_END_GRACE_HOURS * 3_600_000;
}

/** A trip not started 60 min after planned start → MISSED + alert to TM. */
export function hasMissedStart(plannedStart: Date, now: Date, hasStarted: boolean): boolean {
  if (hasStarted) return false;
  return now.getTime() - plannedStart.getTime() >= MISSED_TRIP_GRACE_MINUTES * 60_000;
}

export function delaySeconds(scheduledAt: Date, arrivedAt: Date): number {
  return Math.round((arrivedAt.getTime() - scheduledAt.getTime()) / 1000);
}

export const STOP_ARRIVAL = {
  maxSpeedKmph: STOP_ARRIVAL_SPEED_KMPH,
  minDwellSeconds: STOP_ARRIVAL_DWELL_SECONDS,
};
