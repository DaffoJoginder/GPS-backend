import { TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';

export interface TimeWindow {
  daysOfWeek: number[]; // 0=Sun .. 6=Sat
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function overlaps(a: TimeWindow, b: TimeWindow): boolean {
  const sharesDay = a.daysOfWeek.some((d) => b.daysOfWeek.includes(d));
  if (!sharesDay) return false;
  return toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
}

/** A vehicle cannot be the default on two routes with overlapping windows on the same day. */
export function assertNoVehicleWindowOverlap(candidate: TimeWindow, existing: TimeWindow[]): void {
  const clash = existing.find((w) => overlaps(candidate, w));
  if (clash) {
    throw AppError.conflict(
      TransportErrorCodes.ROUTE_VEHICLE_WINDOW_OVERLAP,
      'This vehicle is already the default on a route with an overlapping time window',
      { clash },
    );
  }
}
