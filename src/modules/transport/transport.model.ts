export const SHIFTS = ["MORNING", "AFTERNOON", "EVENING", "SPECIAL"] as const;
export type Shift = (typeof SHIFTS)[number];

export const DIRECTIONS = ["PICKUP", "DROP"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const TRIP_STATUSES = [
  "SCHEDULED",
  "IN_PROGRESS",
  "COMPLETED",
  "MISSED",
  "CANCELLED",
] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

/** Trips that can still change (start, end, cancel, reassign). */
export const OPEN_TRIP_STATUSES: readonly TripStatus[] = [
  "SCHEDULED",
  "IN_PROGRESS",
];

export const STOP_RADIUS_MIN_M = 10;
export const STOP_RADIUS_MAX_M = 2000;
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A SCHEDULED trip not started this long after its planned start becomes MISSED. */
export const MISSED_AFTER_MINUTES = 60;
/** An IN_PROGRESS trip still running this long after its planned end is completed. */
export const AUTO_END_AFTER_MINUTES = 120;
/** Longest date range one generate request may cover. */
export const MAX_GENERATE_DAYS = 31;

export interface Stop {
  id: string;
  organization_id: string;
  site_id: string;
  name: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  radius_meters: number;
  created_at: Date;
  updated_at: Date;
}

export interface Route {
  id: string;
  organization_id: string;
  site_id: string;
  code: string;
  name: string;
  shift: Shift;
  direction: Direction;
  days_of_week: number[];
  default_vehicle_id: string | null;
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface RouteStop {
  id: string;
  organization_id: string;
  route_id: string;
  stop_id: string;
  sequence: number;
  scheduled_time: string;
}

export type RouteStopRow = RouteStop &
  Pick<Stop, "name" | "landmark" | "latitude" | "longitude" | "radius_meters">;

export interface Trip {
  id: string;
  organization_id: string;
  site_id: string;
  route_id: string;
  trip_date: string;
  status: TripStatus;
  vehicle_id: string | null;
  driver_staff_id: string | null;
  attendant_staff_id: string | null;
  planned_start: Date;
  planned_end: Date;
  started_at: Date | null;
  ended_at: Date | null;
  note: string | null;
  cancel_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface TripStopEvent {
  id: string;
  organization_id: string;
  trip_id: string;
  stop_id: string;
  sequence: number;
  scheduled_at: Date;
  arrived_at: Date | null;
  departed_at: Date | null;
  delay_seconds: number | null;
  status: "PENDING" | "ARRIVED" | "DEPARTED" | "SKIPPED";
  dwell_started_at: Date | null;
}

export type TripStopEventRow = TripStopEvent &
  Pick<Stop, "name" | "latitude" | "longitude" | "radius_meters">;

export interface NamedRef {
  id: string;
  name: string;
}

/** A site with its IANA time zone: route stop times and trip days are wall-clock in it. */
export interface SiteRef extends NamedRef {
  timezone: string;
}

export interface StopView {
  id: string;
  site: NamedRef;
  name: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  routeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StopDetail extends StopView {
  routes: { id: string; code: string; name: string }[];
}

export interface RouteListItem {
  id: string;
  site: SiteRef;
  code: string;
  name: string;
  shift: Shift;
  direction: Direction;
  daysOfWeek: number[];
  active: boolean;
  defaultVehicle: { id: string; registrationNumber: string } | null;
  stopCount: number;
  startTime: string | null;
  endTime: string | null;
  createdAt: string;
}

export interface RouteDetail extends RouteListItem {
  updatedAt: string;
  stops: {
    stopId: string;
    sequence: number;
    scheduledTime: string;
    name: string;
    landmark: string | null;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    assignedPassengers: number;
  }[];
}

export interface TripListItem {
  id: string;
  tripDate: string;
  status: TripStatus;
  site: SiteRef;
  route: {
    id: string;
    code: string;
    name: string;
    shift: Shift;
    direction: Direction;
  };
  vehicle: { id: string; registrationNumber: string } | null;
  driver: NamedRef | null;
  attendant: NamedRef | null;
  plannedStart: string;
  plannedEnd: string;
  startedAt: string | null;
  endedAt: string | null;
  note: string | null;
  cancelReason: string | null;
}

export interface TripDetail extends TripListItem {
  stops: {
    stopId: string;
    sequence: number;
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    scheduledAt: string;
    arrivedAt: string | null;
    departedAt: string | null;
    delaySeconds: number | null;
    status: TripStopEvent["status"];
  }[];
}

export interface GenerateResult {
  from: string;
  to: string;
  created: number;
  existing: number;
  skippedHolidays: number;
}

/** Whether a route runs on `isoDate`'s weekday. */
export function runsOn(route: Pick<Route, "days_of_week">, day: number) {
  return route.days_of_week.includes(day);
}

export function toStopView(
  stop: Stop,
  site: NamedRef,
  routeCount: number,
): StopView {
  return {
    id: stop.id,
    site,
    name: stop.name,
    landmark: stop.landmark,
    latitude: stop.latitude,
    longitude: stop.longitude,
    radiusMeters: stop.radius_meters,
    routeCount,
    createdAt: stop.created_at.toISOString(),
    updatedAt: stop.updated_at.toISOString(),
  };
}
