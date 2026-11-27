export const REPORTS_STORE = Symbol('REPORTS_STORE');

export type ReportsTripRow = {
  id: string;
  tripDate: string;
  routeCode: string;
  routeName: string;
  vehicleRegistration: string;
  vehicleId: string | null;
  plannedStart: Date | null;
  startedAt: Date | null;
  plannedEnd: Date | null;
  endedAt: Date | null;
  status: string;
};

export type ReportsOverspeedAlert = {
  id: string;
  tripId: string | null;
  vehicleId: string;
  vehicleRegistration: string;
  createdAt: Date;
  lat: number | null;
  lng: number | null;
  status: string;
  peakSpeedKmph: number;
  durationSeconds: number;
};

export type ReportsDriver = {
  vehicleId: string;
  userId: string;
  name: string;
};

export type ReportsDistanceRow = {
  day: string;
  vehicleId: string;
  vehicleRegistration: string;
  distanceM: number;
};

export type ReportsAlertRow = {
  id: string;
  createdAt: Date;
  type: string;
  severity: string;
  status: string;
  vehicleRegistration: string;
};

export type ReportsExportJob = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  userId: string;
  reportCode: string;
  format: 'xlsx' | 'pdf';
  filters: Record<string, string>;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  totalRows: number;
  filePath: string | null;
  downloadToken: string | null;
  downloadExpiresAt: Date | null;
  error: string | null;
  createdAt: Date;
  completedAt: Date | null;
};

export type ReportsScope = {
  orgId: string;
  schoolIds: string[] | null;
  from: string;
  to: string;
  start: Date;
  end: Date;
  routeId?: string;
  vehicleId?: string;
  driverId?: string;
  type?: string;
  status?: string;
};

export type ReportsExportCreate = {
  organizationId: string;
  schoolId: string | null;
  userId: string;
  reportCode: string;
  format: 'xlsx' | 'pdf';
  filters: Record<string, string>;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface ReportsStore {
  findSchoolTimezone(schoolId: string): Promise<string | null>;
  findTripsForSummary(scope: ReportsScope): Promise<ReportsTripRow[]>;
  findOverspeedAlertsForTrips(orgId: string, tripIds: string[]): Promise<ReportsOverspeedAlert[]>;
  findDistancesByVehicles(vehicleIds: string[]): Promise<Map<string, number>>;
  findOverspeedAlertsInRange(scope: ReportsScope): Promise<ReportsOverspeedAlert[]>;
  findPrimaryDrivers(vehicleIds: string[]): Promise<ReportsDriver[]>;
  findDailyDistances(scope: ReportsScope): Promise<ReportsDistanceRow[]>;
  findAlertsForSummary(scope: ReportsScope): Promise<ReportsAlertRow[]>;
  createExportJob(input: ReportsExportCreate): Promise<ReportsExportJob>;
  listExportJobs(organizationId: string, userId: string): Promise<ReportsExportJob[]>;
  findExportJobInOrg(id: string, organizationId: string): Promise<ReportsExportJob | null>;
  findExportJobById(id: string): Promise<ReportsExportJob | null>;
  markExportRunning(id: string): Promise<void>;
  completeExportJob(
    id: string,
    input: { totalRows: number; filePath: string; downloadToken: string; downloadExpiresAt: Date; completedAt: Date },
  ): Promise<void>;
  failExportJob(id: string, error: string, completedAt: Date): Promise<void>;
}
