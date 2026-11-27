import type { MovementState } from '../../../workers/telemetry/pipeline/movement-state.util.js';

export const DASHBOARD_STORE = Symbol('DASHBOARD_STORE');

export type DashboardVehicle = {
  id: string;
};

export type DashboardLiveStatus = {
  vehicleId: string;
  movementState: MovementState;
  recordedAt: Date | null;
};

export type DashboardTrip = {
  vehicleId: string | null;
  status: string;
  routeId: string;
};

export type DashboardAlert = {
  id: string;
  type: string;
  severity: string;
  status: string;
  vehicleId: string;
  createdAt: Date;
};

export type DashboardInstall = {
  vehicleId: string;
};

export type DashboardArrival = {
  delaySeconds: number | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface DashboardStore {
  findSchoolTimezone(schoolId: string): Promise<string | null>;
  findVehiclesInScope(orgId: string, schoolIds: string[] | null): Promise<DashboardVehicle[]>;
  findLiveStatuses(vehicleIds: string[]): Promise<DashboardLiveStatus[]>;
  findTripsOnDate(orgId: string, schoolIds: string[] | null, date: string, status?: string): Promise<DashboardTrip[]>;
  countAlertsInRange(orgId: string, schoolIds: string[] | null, start: Date, end: Date): Promise<number>;
  countTripsOnDate(orgId: string, schoolIds: string[] | null, date: string): Promise<number>;
  findArrivalsOnDate(orgId: string, schoolIds: string[] | null, date: string): Promise<DashboardArrival[]>;
  findAlertsInRange(orgId: string, schoolIds: string[] | null, start: Date, end: Date): Promise<DashboardAlert[]>;
  findActiveInstalls(vehicleIds: string[]): Promise<DashboardInstall[]>;
  findAssignedStudentCountOnRoutes(routeIds: string[]): Promise<number>;
}
