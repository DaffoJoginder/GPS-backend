import type { AlertType } from '../../../common/constants/alert.constants.js';
import type { MovementState } from '../pipeline/movement-state.util.js';

export const TELEMETRY_STORE = Symbol('TELEMETRY_STORE');

export type TelemetryDevice = {
  id: string;
  imei: string;
  status: string;
};

export type TelemetryVehicle = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  registrationNumber: string;
  overspeedLimitKmh: number | null;
};

export type TelemetryInstall = {
  vehicleId: string;
};

export type TelemetryLiveStatus = {
  vehicleId: string;
  organizationId: string;
  schoolId: string | null;
  lat: number | null;
  lng: number | null;
  recordedAt: Date | null;
  satellites: number | null;
  gpsValid: boolean | null;
  movementState: MovementState;
  tripId: string | null;
  /** 'GPS', 'LBS' or null (rows from before the column existed are GPS). */
  locationSource: 'GPS' | 'LBS' | null;
  accuracyM: number | null;
  ignition: boolean | null;
  batteryVoltage: number | null;
  gsmSignal: number | null;
  routeId: string | null;
};

export type TelemetryLiveUpsert = {
  vehicleId: string;
  organizationId: string;
  schoolId: string | null;
  deviceId: string;
  imei: string;
  lat: number;
  lng: number;
  speedKmph: number | null;
  heading: number | null;
  ignition: boolean | null;
  batteryVoltage: number | null;
  gsmSignal: number | null;
  satellites: number | null;
  gpsValid: boolean;
  movementState: string;
  recordedAt: Date;
  tripId: string | null;
  routeId: string | null;
  /** Defaults to 'GPS'. */
  locationSource?: 'GPS' | 'LBS';
  accuracyM?: number | null;
};

export type TelemetryPositionInsert = {
  id: string;
  organizationId: string;
  vehicleId: string;
  deviceId: string;
  recordedAt: Date;
  lat: number;
  lng: number;
  speedKmph: number | null;
  heading: number | null;
  satellites: number | null;
  gpsValid: boolean;
  ignition: boolean | null;
  batteryVoltage: number | null;
  gsmSignal: number | null;
  isHistorical: boolean;
  movementState: string;
  /** Defaults to 'GPS'. */
  source?: 'GPS' | 'LBS';
  /** Radius in metres for LBS positions. */
  accuracyM?: number | null;
};

export type TelemetryStopEvent = {
  id: string;
  stopId: string;
  sequence: number;
  status: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  dwellStartedAt: Date | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
  delaySeconds: number | null;
  scheduledAt: Date;
  stopName: string | null;
};

export type TelemetryTrip = {
  id: string;
  organizationId: string;
  vehicleId: string | null;
  routeId: string;
  routeName: string | null;
  routeDirection: string | null;
  stopEvents: TelemetryStopEvent[];
};

export type TelemetryAlertRule = {
  schoolId: string | null;
  thresholdValue: number | null;
  thresholdDurationSeconds: number | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface TelemetryStore {
  findDeviceByImei(imei: string): Promise<TelemetryDevice | null>;
  findVehicleByRegistration(registrationNumber: string): Promise<{ id: string } | null>;
  findVehicleById(vehicleId: string): Promise<TelemetryVehicle | null>;
  findActiveInstallByDevice(deviceId: string): Promise<TelemetryInstall | null>;
  createInstall(vehicleId: string, deviceId: string): Promise<void>;
  markDeviceInstalled(deviceId: string): Promise<void>;
  findLiveStatus(vehicleId: string): Promise<TelemetryLiveStatus | null>;
  incrementDailyDistance(vehicleId: string, day: string, meters: number): Promise<void>;
  upsertLiveStatus(input: TelemetryLiveUpsert): Promise<void>;
  insertPositions(batch: TelemetryPositionInsert[]): Promise<void>;
  findStaleLiveStatuses(cutoff: Date): Promise<TelemetryLiveStatus[]>;
  markLiveOffline(vehicleId: string): Promise<void>;
  findInProgressTripForVehicle(vehicleId: string): Promise<TelemetryTrip | null>;
  saveStopEvents(events: TelemetryStopEvent[]): Promise<void>;
  findEnabledRules(organizationId: string, type: AlertType): Promise<TelemetryAlertRule[]>;
  findAllLiveStatuses(): Promise<TelemetryLiveStatus[]>;
}
