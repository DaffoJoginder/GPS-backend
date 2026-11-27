import { haversineDistanceMeters, isWithinRadius } from './geo.util.js';
import { delaySeconds, STOP_ARRIVAL } from './trip-timing.util.js';

export type TrackedStopStatus = 'PENDING' | 'ARRIVED' | 'DEPARTED' | 'SKIPPED';

export interface TrackedStop {
  stopId: string;
  sequence: number;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  status: TrackedStopStatus;
  dwellStartedAt: Date | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
  delaySeconds: number | null;
  scheduledAt: Date;
}

export interface PositionSample {
  latitude: number;
  longitude: number;
  speedKmph: number;
  at: Date;
}

function inside(stop: TrackedStop, sample: PositionSample): boolean {
  return isWithinRadius(
    haversineDistanceMeters(sample.latitude, sample.longitude, stop.latitude, stop.longitude),
    stop.radiusMeters,
  );
}

/**
 * TRN-07 — one GPS sample against the in-progress trip's stop list.
 * Dwell ≥ 15s under 5 km/h → ARRIVED; leaving the radius → DEPARTED;
 * reaching a later stop without dwelling → earlier PENDING stops SKIPPED.
 */
export function applyPositionToStops(stops: TrackedStop[], sample: PositionSample): TrackedStop[] {
  const next = stops.map((stop) => ({ ...stop }));

  const laterInside = next.findIndex((stop, index) => index > 0 && inside(stop, sample));
  if (laterInside > 0) {
    for (let i = 0; i < laterInside; i += 1) {
      if (next[i].status === 'PENDING') {
        next[i].status = 'SKIPPED';
        next[i].dwellStartedAt = null;
      }
    }
  }

  for (const stop of next) {
    const isInside = inside(stop, sample);
    if (stop.status === 'PENDING') {
      if (isInside && sample.speedKmph < STOP_ARRIVAL.maxSpeedKmph) {
        if (!stop.dwellStartedAt) {
          stop.dwellStartedAt = sample.at;
        } else if ((sample.at.getTime() - stop.dwellStartedAt.getTime()) / 1000 >= STOP_ARRIVAL.minDwellSeconds) {
          stop.status = 'ARRIVED';
          stop.arrivedAt = sample.at;
          stop.delaySeconds = delaySeconds(stop.scheduledAt, sample.at);
        }
      } else {
        stop.dwellStartedAt = null;
      }
    } else if (stop.status === 'ARRIVED' && !isInside) {
      stop.status = 'DEPARTED';
      stop.departedAt = sample.at;
    }
  }

  return next;
}

export function lastStopResolved(stops: TrackedStop[]): boolean {
  if (!stops.length) return false;
  const last = stops[stops.length - 1];
  return last.status === 'ARRIVED' || last.status === 'DEPARTED' || last.status === 'SKIPPED';
}
