import type { Roster } from "../passenger/index.js";
import type { Direction, TripStatus } from "../transport/index.js";

export type CrewRole = "DRIVER" | "ATTENDANT";

/** A trip row with what the field app shows, and the caller's role on it (null: not crew). */
export interface FieldTripRow {
  id: string;
  organization_id: string;
  site_id: string;
  site_name: string;
  route_id: string;
  route_code: string;
  route_name: string;
  direction: Direction;
  trip_date: string;
  status: TripStatus;
  vehicle_id: string | null;
  registration_number: string | null;
  driver_name: string | null;
  attendant_name: string | null;
  planned_start: Date;
  planned_end: Date;
  started_at: Date | null;
  ended_at: Date | null;
  note: string | null;
  crew_role: CrewRole | null;
  reached: number;
  total: number;
}

export interface FieldStopRow {
  stop_id: string;
  sequence: number;
  name: string;
  latitude: number;
  longitude: number;
  scheduled_at: Date;
  arrived_at: Date | null;
  departed_at: Date | null;
  status: "PENDING" | "ARRIVED" | "DEPARTED" | "SKIPPED";
}

export interface FieldTripView {
  id: string;
  tripDate: string;
  status: TripStatus;
  role: CrewRole;
  site: { id: string; name: string };
  route: { id: string; code: string; name: string; direction: Direction };
  vehicle: { id: string; registrationNumber: string } | null;
  driverName: string | null;
  attendantName: string | null;
  plannedStart: string;
  plannedEnd: string;
  startedAt: string | null;
  endedAt: string | null;
  note: string | null;
  progress: { reached: number; total: number };
}

export interface FieldTripDetail extends FieldTripView {
  stops: {
    stopId: string;
    sequence: number;
    name: string;
    latitude: number;
    longitude: number;
    scheduledAt: string;
    arrivedAt: string | null;
    departedAt: string | null;
    status: FieldStopRow["status"];
  }[];
  /** What the caller may do now; the endpoints check again. */
  actions: {
    start: boolean;
    end: boolean;
    markAttendance: boolean;
    sos: boolean;
  };
  /** Null without attendance.mark (or without the passengers module). */
  roster: Roster | null;
}

export interface FieldToday {
  date: string;
  trips: FieldTripView[];
}

export function toFieldTripView(row: FieldTripRow): FieldTripView {
  return {
    id: row.id,
    tripDate: row.trip_date,
    status: row.status,
    role: row.crew_role ?? "ATTENDANT",
    site: { id: row.site_id, name: row.site_name },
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
    driverName: row.driver_name,
    attendantName: row.attendant_name,
    plannedStart: row.planned_start.toISOString(),
    plannedEnd: row.planned_end.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null,
    endedAt: row.ended_at?.toISOString() ?? null,
    note: row.note,
    progress: { reached: row.reached, total: row.total },
  };
}
