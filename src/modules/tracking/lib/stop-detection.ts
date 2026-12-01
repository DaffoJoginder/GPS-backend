import { haversineMeters } from "./geo.js";

export type StopStatus = "PENDING" | "ARRIVED" | "DEPARTED" | "SKIPPED";

export interface TrackedStop {
  id: string;
  sequence: number;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  scheduledAt: Date;
  status: StopStatus;
  dwellStartedAt: Date | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
  delaySeconds: number | null;
}

export interface Sample {
  lat: number;
  lng: number;
  speedKmph: number;
  at: Date;
}

/** Under this speed inside a stop's radius counts as dwelling. */
export const ARRIVAL_MAX_SPEED_KMPH = 5;
/** Dwelling this long marks the stop ARRIVED. */
export const ARRIVAL_MIN_DWELL_SECONDS = 15;

const inside = (stop: TrackedStop, s: Sample) =>
  haversineMeters(s.lat, s.lng, stop.latitude, stop.longitude) <=
  stop.radiusMeters;

/**
 * One live fix against the running trip's stops (ported from the old
 * stop-detection util): dwelling ≥ 15 s under 5 km/h inside a stop's radius
 * → ARRIVED (with delay vs schedule); leaving it → DEPARTED; being inside a
 * later stop → earlier PENDING stops SKIPPED. Returns the stops that changed.
 */
export function applyFix(stops: TrackedStop[], sample: Sample): TrackedStop[] {
  const changed = new Set<TrackedStop>();
  const ordered = [...stops].sort((a, b) => a.sequence - b.sequence);

  const laterInside = ordered.findIndex(
    (stop, i) => i > 0 && stop.status === "PENDING" && inside(stop, sample),
  );
  for (let i = 0; i < laterInside; i += 1) {
    const stop = ordered[i];
    if (stop.status === "PENDING") {
      stop.status = "SKIPPED";
      stop.dwellStartedAt = null;
      changed.add(stop);
    }
  }

  for (const stop of ordered) {
    const isInside = inside(stop, sample);
    if (stop.status === "PENDING") {
      if (isInside && sample.speedKmph < ARRIVAL_MAX_SPEED_KMPH) {
        if (!stop.dwellStartedAt) {
          stop.dwellStartedAt = sample.at;
          changed.add(stop);
        } else if (
          (sample.at.getTime() - stop.dwellStartedAt.getTime()) / 1000 >=
          ARRIVAL_MIN_DWELL_SECONDS
        ) {
          stop.status = "ARRIVED";
          stop.arrivedAt = sample.at;
          stop.delaySeconds = Math.round(
            (sample.at.getTime() - stop.scheduledAt.getTime()) / 1000,
          );
          changed.add(stop);
        }
      } else if (stop.dwellStartedAt) {
        stop.dwellStartedAt = null;
        changed.add(stop);
      }
    } else if (stop.status === "ARRIVED" && !isInside) {
      stop.status = "DEPARTED";
      stop.departedAt = sample.at;
      changed.add(stop);
    }
  }
  return [...changed];
}

/** Stops passed so far and the next one to reach. */
export function progressOf(
  stops: { status: StopStatus; sequence: number; name: string }[],
) {
  const ordered = [...stops].sort((a, b) => a.sequence - b.sequence);
  const reached = ordered.filter((s) => s.status !== "PENDING").length;
  const next = ordered.find(
    (s) => s.status === "PENDING" || s.status === "ARRIVED",
  );
  return { reached, total: ordered.length, nextStopName: next?.name ?? null };
}
