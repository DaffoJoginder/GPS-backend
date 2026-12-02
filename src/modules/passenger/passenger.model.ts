export const PASSENGER_STATUSES = ["ACTIVE", "INACTIVE", "LEFT"] as const;
export type PassengerStatus = (typeof PASSENGER_STATUSES)[number];

export const RELATIONS = ["FATHER", "MOTHER", "GUARDIAN", "OTHER"] as const;
export type Relation = (typeof RELATIONS)[number];

export const ATTENDANCE_EVENTS = ["BOARDED", "ALIGHTED", "ABSENT"] as const;
export type AttendanceEvent = (typeof ATTENDANCE_EVENTS)[number];
export type AttendanceState = "NONE" | AttendanceEvent;

/** CSV import limits (the old endpoint had no upload size limit). */
export const IMPORT_MAX_BYTES = 1024 * 1024;
export const IMPORT_MAX_ROWS = 5000;
/** Row errors kept on the job record (the count is always exact). */
export const IMPORT_MAX_STORED_ERRORS = 500;
/** Marks handled per transaction; a batch of any accepted size is split into these. */
export const ATTENDANCE_CHUNK = 250;
export const ATTENDANCE_MAX_BATCH = 2000;

/**
 * Industry-specific rider attributes, stored in passengers.profile (jsonb).
 * Only these keys are accepted; the UI labels them per industry (a school's
 * class and section).
 */
export interface PassengerProfile {
  grade?: string;
  section?: string;
}

export interface Passenger {
  id: string;
  organization_id: string;
  site_id: string;
  external_id: string;
  first_name: string;
  last_name: string | null;
  photo_url: string | null;
  /** Uploaded photo (files, purpose PASSENGER_PHOTO). */
  photo_file_id: string | null;
  profile: PassengerProfile;
  status: PassengerStatus;
  created_at: Date;
  updated_at: Date;
}

export interface PassengerGuardian {
  id: string;
  organization_id: string;
  passenger_id: string;
  user_id: string;
  relation: Relation;
  is_primary: boolean;
  receives_alerts: boolean;
  created_at: Date;
}

export type GuardianRow = PassengerGuardian & {
  name: string;
  phone: string | null;
  email: string | null;
};

export interface PassengerTransport {
  id: string;
  organization_id: string;
  passenger_id: string;
  pickup_route_id: string | null;
  pickup_stop_id: string | null;
  drop_route_id: string | null;
  drop_stop_id: string | null;
  valid_from: string;
  valid_to: string | null;
  created_by: string | null;
  created_at: Date;
}

export type TransportRow = PassengerTransport & {
  pickup_route_code: string | null;
  pickup_route_name: string | null;
  pickup_stop_name: string | null;
  drop_route_code: string | null;
  drop_route_name: string | null;
  drop_stop_name: string | null;
};

export interface ImportRowError {
  row: number;
  externalId: string | null;
  messageKey: string;
  field: string | null;
}

export interface ImportJob {
  id: string;
  organization_id: string;
  site_id: string | null;
  kind: string;
  status: "RUNNING" | "COMPLETED" | "FAILED";
  file_name: string | null;
  file_sha256: string;
  total_rows: number;
  created_count: number;
  updated_count: number;
  failed_count: number;
  errors: ImportRowError[];
  created_by: string | null;
  created_at: Date;
  completed_at: Date | null;
}

export interface TripAttendance {
  id: string;
  organization_id: string;
  trip_id: string;
  passenger_id: string;
  stop_id: string | null;
  event: AttendanceEvent;
  marked_at: Date;
  latitude: number | null;
  longitude: number | null;
  marked_by: string | null;
  created_at: Date;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface ProfileView {
  grade: string | null;
  section: string | null;
}

export interface Leg {
  routeId: string;
  routeCode: string;
  routeName: string;
  stopId: string;
  stopName: string;
}

export interface TransportView {
  id: string;
  pickup: Leg | null;
  drop: Leg | null;
  validFrom: string;
  validTo: string | null;
}

export interface GuardianView {
  userId: string;
  name: string;
  phone: string | null;
  email: string | null;
  relation: Relation;
  isPrimary: boolean;
  receivesAlerts: boolean;
}

export interface PassengerListItem {
  id: string;
  site: NamedRef;
  externalId: string;
  firstName: string;
  lastName: string | null;
  name: string;
  profile: ProfileView;
  photoUrl: string | null;
  /** Uploaded photo; its bytes are at GET /api/files/:id/content. */
  photoFileId: string | null;
  status: PassengerStatus;
  primaryGuardian: {
    userId: string;
    name: string;
    phone: string | null;
  } | null;
  transport: { pickup: Leg | null; drop: Leg | null } | null;
  createdAt: string;
}

export interface PassengerDetail extends PassengerListItem {
  guardians: GuardianView[];
  updatedAt: string;
}

export interface ImportJobView {
  id: string;
  site: NamedRef | null;
  status: ImportJob["status"];
  fileName: string | null;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  failedCount: number;
  errors: ImportRowError[];
  createdAt: string;
  completedAt: string | null;
}

export interface MarkResult {
  passengerId: string;
  event: AttendanceEvent;
  result: "recorded" | "duplicate" | "rejected";
  messageKey: string | null;
  state: AttendanceState;
}

export function fullName(p: Pick<Passenger, "first_name" | "last_name">) {
  return [p.first_name, p.last_name].filter(Boolean).join(" ");
}

export function toProfileView(profile: PassengerProfile | null): ProfileView {
  return { grade: profile?.grade ?? null, section: profile?.section ?? null };
}

export function toGuardianView(row: GuardianRow): GuardianView {
  return {
    userId: row.user_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    relation: row.relation,
    isPrimary: row.is_primary,
    receivesAlerts: row.receives_alerts,
  };
}

export function toTransportView(row: TransportRow): TransportView {
  const leg = (kind: "pickup" | "drop"): Leg | null => {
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
  return {
    id: row.id,
    pickup: leg("pickup"),
    drop: leg("drop"),
    validFrom: row.valid_from,
    validTo: row.valid_to,
  };
}

/** Attendance state from a passenger's marks on one trip. */
export function stateFrom(events: Iterable<AttendanceEvent>): AttendanceState {
  const set = new Set(events);
  if (set.has("ABSENT")) return "ABSENT";
  if (set.has("ALIGHTED")) return "ALIGHTED";
  if (set.has("BOARDED")) return "BOARDED";
  return "NONE";
}

/** One BOARDED then one ALIGHTED per trip; ABSENT only before boarding, and final. */
export function canRecord(
  state: AttendanceState,
  event: AttendanceEvent,
): boolean {
  switch (state) {
    case "NONE":
      return event === "BOARDED" || event === "ABSENT";
    case "BOARDED":
      return event === "ALIGHTED";
    default:
      return false;
  }
}
