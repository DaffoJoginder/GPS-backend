import type { MovementState } from '../../../workers/telemetry/pipeline/movement-state.util.js';
import type { OrgVehicleScope } from '../utils/vehicle-scope.util.js';

export const TRACKING_STORE = Symbol('TRACKING_STORE');

export type TrackingTripStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'MISSED' | 'CANCELLED';
export type TrackingStopStatus = 'PENDING' | 'ARRIVED' | 'DEPARTED' | 'SKIPPED';

export type { OrgVehicleScope };

export type TrackingVehicle = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  schoolName: string | null;
  registrationNumber: string;
};

export type TrackingLiveStatus = {
  vehicleId: string;
  imei: string | null;
  lat: number | null;
  lng: number | null;
  speedKmph: number | null;
  heading: number | null;
  ignition: boolean | null;
  batteryVoltage: number | null;
  gsmSignal: number | null;
  satellites: number | null;
  gpsValid: boolean | null;
  movementState: MovementState;
  recordedAt: Date | null;
  updatedAt: Date;
  /** 'GPS', 'LBS' (cell towers / Wi-Fi estimate) or null for rows from before the column existed. */
  locationSource: 'GPS' | 'LBS' | null;
  /** Radius in metres when the position is an LBS estimate. */
  accuracyM: number | null;
};

export type TrackingPerson = {
  id: string;
  name: string;
};

export type TrackingStopEvent = {
  stopId: string;
  name: string | null;
  status: TrackingStopStatus;
  sequence: number;
  scheduledAt: Date;
  arrivedAt: Date | null;
  lat: number | null;
  lng: number | null;
};

export type TrackingLiveTrip = {
  id: string;
  vehicleId: string | null;
  status: TrackingTripStatus;
  route: { id: string; name: string; code: string } | null;
  driver: TrackingPerson | null;
  stopEvents: TrackingStopEvent[];
};

export type TrackingStaffAssignment = {
  vehicleId: string;
  assignmentRole: 'PRIMARY' | 'BACKUP';
  user: TrackingPerson | null;
};

export type TrackingTrip = {
  id: string;
  organizationId: string;
  vehicleId: string | null;
  routeId: string;
  status: TrackingTripStatus;
  driverId: string | null;
  attendantId: string | null;
  startedAt: Date | null;
  plannedStart: Date | null;
  createdAt: Date;
  endedAt: Date | null;
  stopEvents: TrackingStopEvent[];
};

export type TrackingPosition = {
  lat: number;
  lng: number;
  recordedAt: Date;
  speedKmph: number | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface TrackingStore {
  findVehiclesInOrg(scope: OrgVehicleScope): Promise<TrackingVehicle[]>;
  findVehiclesOnActiveRoutes(routeIds: string[]): Promise<TrackingVehicle[]>;
  findVehiclesAssignedToUser(userId: string): Promise<TrackingVehicle[]>;
  findVehicleById(vehicleId: string): Promise<TrackingVehicle | null>;
  findLiveStatuses(vehicleIds: string[]): Promise<TrackingLiveStatus[]>;
  findInProgressTripsForVehicles(vehicleIds: string[]): Promise<TrackingLiveTrip[]>;
  findStaffOnVehicles(vehicleIds: string[]): Promise<TrackingStaffAssignment[]>;
  findTripById(tripId: string): Promise<TrackingTrip | null>;
  hasInProgressTripOnRoute(routeId: string): Promise<boolean>;
  findStopEventsForVehicle(vehicleId: string, from: Date, to: Date): Promise<TrackingStopEvent[]>;
  findPositions(vehicleId: string, from: Date, to: Date): Promise<TrackingPosition[]>;
  findDailyDistanceM(vehicleId: string, day: string): Promise<number>;
  isStaffAssigned(vehicleId: string, userId: string): Promise<boolean>;
  findGuardianRouteIds(userId: string): Promise<string[]>;
}
