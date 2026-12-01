import type { MovementState, LiveState } from "./lib/movement.js";
import type { StopStatus } from "./lib/stop-detection.js";

export type LocationSource = "GPS" | "LBS";

/** What an IMEI resolves to (telemetry enrichment). */
export interface DeviceTarget {
  imei: string;
  deviceId: string;
  /** Null while the device is in stock (not allocated). */
  orgId: string | null;
  /** Null while the device isn't installed on a (live) vehicle. */
  vehicleId: string | null;
  siteId: string | null;
  registrationNumber: string | null;
  /** The organisation's IANA zone, for daily distance. */
  timezone: string;
}

export interface LiveStatusRow {
  vehicle_id: string;
  organization_id: string;
  device_id: string | null;
  lat: number;
  lng: number;
  speed_kmph: number | null;
  heading: number | null;
  satellites: number | null;
  ignition: boolean | null;
  movement_state: MovementState;
  location_source: LocationSource;
  accuracy_m: number | null;
  recorded_at: Date;
  gps_recorded_at: Date | null;
  trip_id: string | null;
  route_id: string | null;
}

export interface RunningTripStop {
  id: string;
  stop_id: string;
  sequence: number;
  name: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
  scheduled_at: Date;
  status: StopStatus;
  dwell_started_at: Date | null;
  arrived_at: Date | null;
  departed_at: Date | null;
  delay_seconds: number | null;
}

export interface RunningTrip {
  id: string;
  route_id: string;
  route_code: string;
  route_name: string;
  site_id: string;
  /** YYYY-MM-DD (site-local service date). */
  trip_date: string;
  started_at: Date | null;
  stops: RunningTripStop[];
}

export interface PositionRow {
  organization_id: string;
  vehicle_id: string;
  device_id: string;
  recorded_at: Date;
  device_time: Date;
  lat: number;
  lng: number;
  speed_kmph: number | null;
  heading: number | null;
  altitude_m: number | null;
  satellites: number | null;
  gps_valid: boolean;
  ignition: boolean | null;
  battery_voltage: number | null;
  gsm_signal: number | null;
  is_historical: boolean;
  time_corrected: boolean;
  source: LocationSource;
  accuracy_m: number | null;
}

export interface DeviceStatusPatch {
  online: boolean;
  statusAt: Date;
  reason: string;
  ignition?: boolean;
  batteryVoltage?: number;
  batteryPercent?: number;
  externalVoltage?: number | null;
  externalPower?: boolean;
  gsmSignal?: number;
  fuelCut?: boolean;
  armed?: boolean;
  iccid?: string;
  imsi?: string;
}

export interface DeviceStatusRow {
  device_id: string;
  online: boolean;
  last_seen_at: Date | null;
  status_at: Date | null;
  status_reason: string | null;
  ignition: boolean | null;
  battery_voltage: number | null;
  battery_percent: number | null;
  external_voltage: number | null;
  external_power: boolean | null;
  gsm_signal: number | null;
}

/** A stored device alarm (gps.alarm.v1), what Phase 8 turns into alerts. */
export interface DeviceAlarm {
  id: string;
  organization_id: string;
  device_id: string;
  vehicle_id: string | null;
  protocol: string;
  alarm_code: number;
  alarm_name: string | null;
  device_time: Date;
  server_time: Date;
  lat: number | null;
  lng: number | null;
  received_at: Date;
  processed_at: Date | null;
}

// --- API views -------------------------------------------------------------

export interface LivePosition {
  lat: number;
  lng: number;
  speedKmph: number | null;
  heading: number | null;
  recordedAt: string;
  source: LocationSource;
  accuracyM: number | null;
}

export interface LiveVehicle {
  vehicleId: string;
  registrationNumber: string;
  siteId: string | null;
  siteName: string | null;
  hasDevice: boolean;
  position: LivePosition | null;
  movementState: LiveState;
  online: boolean;
  lastSeenAt: string | null;
  ignition: boolean | null;
  batteryPercent: number | null;
  batteryVoltage: number | null;
  externalPower: boolean | null;
  gsmSignal: number | null;
  trip: {
    id: string;
    routeId: string;
    routeCode: string;
    routeName: string;
    reached: number;
    total: number;
    nextStopName: string | null;
  } | null;
}

export interface TrackPointView {
  lat: number;
  lng: number;
  recordedAt: string;
  speedKmph: number | null;
  source: LocationSource;
}

export interface StopEventView {
  tripId: string;
  stopId: string;
  stopName: string;
  sequence: number;
  status: StopStatus;
  scheduledAt: string;
  arrivedAt: string | null;
  departedAt: string | null;
  delaySeconds: number | null;
  lat: number;
  lng: number;
}
