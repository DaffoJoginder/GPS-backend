import { haversineMeters } from "./geo.js";

/** Stored movement states; OFFLINE / NO_DATA are derived when reading. */
export type MovementState = "MOVING" | "IDLE" | "STOPPED";
export type LiveState = MovementState | "OFFLINE" | "NO_DATA";

const MOVING_SPEED_KMPH = 5;

/**
 * MOVING at ≥ 5 km/h; otherwise IDLE with the engine on, STOPPED with it
 * off. A device that doesn't report ignition (null) is MOVING or STOPPED by
 * speed alone. Never OFFLINE: that depends on when you look, so it's derived
 * at read time (the old worker stamped backlog fixes OFFLINE as it replayed them).
 */
export function classifyMovement(
  speedKmph: number | null,
  ignition: boolean | null,
): MovementState {
  const moving = (speedKmph ?? 0) >= MOVING_SPEED_KMPH;
  if (ignition === null) return moving ? "MOVING" : "STOPPED";
  if (!ignition) return "STOPPED";
  return moving ? "MOVING" : "IDLE";
}

/** What a reader sees: OFFLINE when the device says so or has been silent too long. */
export function liveState(input: {
  stored: MovementState | null;
  online: boolean | null;
  lastSeenAt: Date | null;
  now: Date;
  offlineSeconds: number;
}): LiveState {
  if (!input.lastSeenAt && !input.stored) return "NO_DATA";
  const silent =
    !input.lastSeenAt ||
    input.now.getTime() - input.lastSeenAt.getTime() >
      input.offlineSeconds * 1000;
  if (input.online === false || silent) return "OFFLINE";
  return input.stored ?? "STOPPED";
}

/**
 * `liveState` as a SQL expression, for aggregate reads (dashboard, device
 * health report) that can't load every row. `live` aliases
 * vehicle_live_status, `status` device_status. Bindings, in order: the
 * reference time (timestamptz) and the offline threshold in seconds.
 */
export function liveStateSql(live: string, status: string): string {
  const seen = `COALESCE(${status}.last_seen_at, ${live}.recorded_at)`;
  return `CASE
    WHEN ${seen} IS NULL AND ${live}.movement_state IS NULL THEN 'NO_DATA'
    WHEN ${status}.online = false OR ${seen} IS NULL
      OR ${seen} < ?::timestamptz - make_interval(secs => ?) THEN 'OFFLINE'
    ELSE COALESCE(${live}.movement_state, 'STOPPED') END`;
}

export interface Fix {
  lat: number;
  lng: number;
  recordedAt: Date;
  satellites: number | null;
  gpsValid: boolean;
}

export type NoiseReason =
  "INVALID_FIX" | "LOW_SATELLITES" | "JUMP" | "NULL_ISLAND";

const MAX_PLAUSIBLE_SPEED_KMPH = 150;
const MIN_SATELLITES = 3;
/** Beyond this gap a big move is believable (towed, device moved), so no jump check. */
const JUMP_WINDOW_MS = 10 * 60_000;

/**
 * Fixes that must not move the vehicle: invalid fix, too few satellites,
 * (0,0), or an implied speed over 150 km/h from the previous accepted fix
 * within the last 10 minutes (so one bad accepted fix can't block the
 * vehicle forever).
 */
export function noiseReason(prev: Fix | null, curr: Fix): NoiseReason | null {
  if (!curr.gpsValid) return "INVALID_FIX";
  if (curr.lat === 0 && curr.lng === 0) return "NULL_ISLAND";
  if (curr.satellites !== null && curr.satellites < MIN_SATELLITES) {
    return "LOW_SATELLITES";
  }
  if (prev) {
    const ms = curr.recordedAt.getTime() - prev.recordedAt.getTime();
    if (ms > 0 && ms <= JUMP_WINDOW_MS) {
      const kmph =
        (haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng) /
          (ms / 1000)) *
        3.6;
      if (kmph > MAX_PLAUSIBLE_SPEED_KMPH) return "JUMP";
    }
  }
  return null;
}
