import type { EffectiveSettings, SiteSettings } from "../site/index.js";
import type { AttendanceEvent } from "../passenger/index.js";
import type { Direction, TripStatus } from "../transport/index.js";

/** Recent trips a parent may look back on. */
export const HISTORY_DEFAULT_DAYS = 14;
export const HISTORY_MAX_DAYS = 30;
export const HISTORY_MAX_TRIPS = 40;
/** How far ahead the "next trip" is looked for. */
export const NEXT_TRIP_DAYS = 7;

export interface ChildRow {
  id: string;
  site_id: string;
  site_name: string;
  first_name: string;
  last_name: string | null;
  photo_url: string | null;
  profile: { grade?: string; section?: string } | null;
  status: string;
  relation: string;
}

export interface LegRow {
  passenger_id: string;
  pickup_route_id: string | null;
  pickup_route_code: string | null;
  pickup_route_name: string | null;
  pickup_stop_id: string | null;
  pickup_stop_name: string | null;
  drop_route_id: string | null;
  drop_route_code: string | null;
  drop_route_name: string | null;
  drop_stop_id: string | null;
  drop_stop_name: string | null;
}

/** A trip the child rides (by their transport assignment on its date). */
export interface ChildTripRow {
  id: string;
  site_id: string;
  trip_date: string;
  status: TripStatus;
  route_id: string;
  route_code: string;
  route_name: string;
  direction: Direction;
  vehicle_id: string | null;
  registration_number: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  planned_start: Date;
  planned_end: Date;
  started_at: Date | null;
  ended_at: Date | null;
  child_stop_id: string | null;
  reached: number;
  total: number;
}

export interface StopEventRow {
  stop_id: string;
  sequence: number;
  name: string;
  latitude: number;
  longitude: number;
  status: "PENDING" | "ARRIVED" | "DEPARTED" | "SKIPPED";
  arrived_at: Date | null;
  departed_at: Date | null;
}

export interface AttendanceRow {
  trip_id: string;
  event: AttendanceEvent;
  marked_at: Date;
}

export interface SettingsRow {
  default_settings: Partial<EffectiveSettings> | null;
  settings: SiteSettings | null;
}

// --- API views -------------------------------------------------------------

export interface LegView {
  routeId: string;
  routeCode: string;
  routeName: string;
  stopId: string;
  stopName: string;
}

export interface AttendanceView {
  event: AttendanceEvent;
  at: string;
}

export interface ChildTripSummary {
  id: string;
  tripDate: string;
  status: TripStatus;
  route: { id: string; code: string; name: string; direction: Direction };
  vehicle: { id: string; registrationNumber: string } | null;
  plannedStart: string;
  plannedEnd: string;
  startedAt: string | null;
  endedAt: string | null;
  /** Stops passed so far out of all (no ETA). */
  progress: { reached: number; total: number };
  childStopId: string | null;
  attendance: AttendanceView[];
}

export interface ChildView {
  id: string;
  name: string;
  site: { id: string; name: string };
  profile: { grade: string | null; section: string | null };
  photoUrl: string | null;
  relation: string;
  pickup: LegView | null;
  drop: LegView | null;
  /** The running trip, else the next one, else today's last one; null when none. */
  trip: ChildTripSummary | null;
}

export interface ChildDetail extends ChildView {
  stops: {
    stopId: string;
    sequence: number;
    name: string;
    latitude: number;
    longitude: number;
    status: StopEventRow["status"];
    arrivedAt: string | null;
    departedAt: string | null;
    isChildStop: boolean;
  }[];
  /** The trip's driver; `phone` only where the site lets parents see it (showDriverPhone). */
  driver: { name: string; phone: string | null } | null;
}

export interface ChildLive {
  tripId: string;
  vehicleId: string;
  registrationNumber: string;
  position: {
    lat: number;
    lng: number;
    speedKmph: number | null;
    heading: number | null;
    recordedAt: string;
    source: "GPS" | "LBS";
    accuracyM: number | null;
  } | null;
  movementState: string;
  online: boolean;
  lastSeenAt: string | null;
  progress: { reached: number; total: number; nextStopName: string | null };
}

export function childName(row: Pick<ChildRow, "first_name" | "last_name">) {
  return [row.first_name, row.last_name].filter(Boolean).join(" ");
}

export function toLegs(row: LegRow | undefined): {
  pickup: LegView | null;
  drop: LegView | null;
} {
  const leg = (kind: "pickup" | "drop"): LegView | null => {
    if (!row) return null;
    const routeId = row[`${kind}_route_id`];
    const stopId = row[`${kind}_stop_id`];
    return routeId && stopId
      ? {
          routeId,
          routeCode: row[`${kind}_route_code`] ?? "",
          routeName: row[`${kind}_route_name`] ?? "",
          stopId,
          stopName: row[`${kind}_stop_name`] ?? "",
        }
      : null;
  };
  return { pickup: leg("pickup"), drop: leg("drop") };
}

/**
 * The trip to show for a child: the running one; else the next scheduled one
 * (today or later, earliest first); else the latest of today's finished
 * ones. `rows` are the child's trips around today.
 */
export function pickCurrentTrip(
  rows: ChildTripRow[],
  today: string,
): ChildTripRow | undefined {
  const running = rows
    .filter((t) => t.status === "IN_PROGRESS")
    .sort(
      (a, b) => (b.started_at?.getTime() ?? 0) - (a.started_at?.getTime() ?? 0),
    )[0];
  if (running) return running;
  const next = rows
    .filter((t) => t.status === "SCHEDULED" && t.trip_date >= today)
    .sort((a, b) => a.planned_start.getTime() - b.planned_start.getTime())[0];
  if (next) return next;
  return rows
    .filter((t) => t.trip_date === today)
    .sort((a, b) => b.planned_start.getTime() - a.planned_start.getTime())[0];
}

export function toTripSummary(
  row: ChildTripRow,
  attendance: AttendanceRow[],
): ChildTripSummary {
  return {
    id: row.id,
    tripDate: row.trip_date,
    status: row.status,
    route: {
      id: row.route_id,
      code: row.route_code,
      name: row.route_name,
      direction: row.direction,
    },
    vehicle:
      row.vehicle_id && row.registration_number
        ? { id: row.vehicle_id, registrationNumber: row.registration_number }
        : null,
    plannedStart: row.planned_start.toISOString(),
    plannedEnd: row.planned_end.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    endedAt: row.ended_at?.toISOString() ?? null,
    progress: { reached: row.reached, total: row.total },
    childStopId: row.child_stop_id,
    attendance: attendance
      .filter((a) => a.trip_id === row.id)
      .sort((a, b) => a.marked_at.getTime() - b.marked_at.getTime())
      .map((a) => ({ event: a.event, at: a.marked_at.toISOString() })),
  };
}
