import type { RouteDirection, RouteShift } from '../dto/create-route.dto.js';
import type { TripStatus } from '../dto/list-trips.dto.js';

export const TRANSPORT_STORE = Symbol('TRANSPORT_STORE');

export type TransportStopStatus = 'PENDING' | 'ARRIVED' | 'DEPARTED' | 'SKIPPED';

export type TransportStopKind = 'STOP' | 'SCHOOL';

export type TransportStop = {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  kind: TransportStopKind;
};

export type TransportSchool = {
  id: string;
  organizationId: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  status: 'ACTIVE' | 'INACTIVE';
};

export type TransportVehicle = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  registrationNumber: string;
  seatingCapacity: number;
  status: string;
};

export type TransportRoute = {
  id: string;
  organizationId: string;
  schoolId: string;
  code: string;
  name: string;
  shift: RouteShift;
  direction: RouteDirection;
  daysOfWeek: number[];
  defaultVehicleId: string | null;
  active: boolean;
  distanceKm: number | null;
  durationMinutes: number | null;
  polyline: string | null;
  defaultVehicle: { id: string; registrationNumber: string; seatingCapacity: number } | null;
};

export type TransportRouteStop = {
  stopId: string;
  sequence: number;
  scheduledTime: string;
  stop: TransportStop | null;
};

export type TransportStudentAssignment = {
  studentId: string;
  pickupRouteId: string;
  pickupStopId: string;
  dropRouteId: string;
  dropStopId: string;
};

export type TransportStudent = {
  id: string;
  admissionNo: string;
  firstName: string;
  lastName: string | null;
  className: string;
  section: string | null;
};

export type TransportTripStopEvent = {
  id: string;
  stopId: string;
  sequence: number;
  status: TransportStopStatus;
  scheduledAt: Date;
  arrivedAt: Date | null;
  departedAt: Date | null;
  delaySeconds: number | null;
  dwellStartedAt: Date | null;
  stop: {
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  };
};

export type TransportTrip = {
  id: string;
  organizationId: string;
  schoolId: string;
  routeId: string;
  tripDate: string;
  status: TripStatus;
  vehicleId: string | null;
  driverId: string | null;
  attendantId: string | null;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  warning: string | null;
  route: { name: string; code: string; direction: RouteDirection } | null;
  vehicle: { registrationNumber: string } | null;
  driver: { name: string } | null;
  stopEvents: TransportTripStopEvent[];
};

export type TransportHoliday = {
  date: string;
  suspendsTransport: boolean;
};

export type TransportVehicleStaff = {
  userId: string;
  assignmentRole: 'PRIMARY' | 'BACKUP';
};

export type TransportListStopsQuery = {
  organizationId: string;
  schoolIds?: string[];
  schoolId?: string;
  search?: string;
  bounds?: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  sortField: 'name' | 'createdAt';
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type TransportStopInsert = {
  organizationId: string;
  schoolId: string;
  name: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  kind: TransportStopKind;
};

export type TransportStopPatch = Partial<{
  name: string;
  landmark: string | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  schoolId: string;
}>;

export type TransportListRoutesQuery = {
  organizationId: string;
  schoolIds?: string[];
  schoolId?: string;
  shift?: RouteShift;
  direction?: RouteDirection;
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type TransportRouteInsert = {
  organizationId: string;
  schoolId: string;
  code: string;
  name: string;
  shift: RouteShift;
  direction: RouteDirection;
  daysOfWeek: number[];
  defaultVehicleId: string | null;
  active: boolean;
  distanceKm?: number | null;
  durationMinutes?: number | null;
};

export type TransportRoutePatch = Partial<{
  name: string;
  shift: RouteShift;
  direction: RouteDirection;
  daysOfWeek: number[];
  defaultVehicleId: string | null;
  distanceKm: number | null;
  durationMinutes: number | null;
  polyline: string | null;
}>;

export type TransportRouteStopReplace = {
  stopId: string;
  sequence: number;
  scheduledTime: string;
};

export type TransportListTripsQuery = {
  organizationId: string;
  tripDate: string;
  schoolIds?: string[];
  schoolId?: string;
  status?: TripStatus;
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type TransportTripPatch = Partial<{
  status: TripStatus;
  startedAt: Date | null;
  endedAt: Date | null;
  warning: string | null;
  vehicleId: string | null;
  driverId: string | null;
  attendantId: string | null;
}>;

export type TransportStopEventPatch = Partial<{
  status: TransportStopStatus;
  dwellStartedAt: Date | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
  delaySeconds: number | null;
}>;

export type TransportScheduledTripInsert = {
  organizationId: string;
  schoolId: string;
  routeId: string;
  tripDate: string;
  vehicleId: string | null;
  driverId: string | null;
  attendantId: string | null;
  plannedStart: Date;
  plannedEnd: Date;
};

export type TransportTripEventInsert = {
  tripId: string;
  stopId: string;
  sequence: number;
  scheduledAt: Date;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface TransportStore {
  listStops(query: TransportListStopsQuery): Promise<{ rows: TransportStop[]; total: number }>;
  findStopById(id: string): Promise<TransportStop | null>;
  insertStop(input: TransportStopInsert): Promise<TransportStop>;
  updateStop(id: string, patch: TransportStopPatch): Promise<TransportStop>;
  deleteStop(id: string): Promise<void>;
  isStopOnAnyRoute(stopId: string): Promise<boolean>;
  findSchoolAnchor(schoolId: string): Promise<TransportStop | null>;
  findSchoolInOrg(schoolId: string, organizationId?: string): Promise<TransportSchool | null>;
  findStopsByIds(ids: string[]): Promise<TransportStop[]>;

  listRoutes(query: TransportListRoutesQuery): Promise<{ rows: TransportRoute[]; total: number }>;
  findRouteById(id: string): Promise<TransportRoute | null>;
  hasRouteCode(schoolId: string, code: string): Promise<boolean>;
  insertRoute(input: TransportRouteInsert): Promise<TransportRoute>;
  updateRoute(id: string, patch: TransportRoutePatch): Promise<TransportRoute>;
  deleteRoute(id: string): Promise<void>;
  hasInProgressTripOnRoute(routeId: string): Promise<boolean>;
  listRouteStops(routeId: string): Promise<TransportRouteStop[]>;
  replaceRouteStops(routeId: string, stops: TransportRouteStopReplace[]): Promise<void>;
  listActiveAssignmentsOnRoute(
    routeId: string,
    direction: RouteDirection,
  ): Promise<TransportStudentAssignment[]>;
  listActiveStudentsByIds(ids: string[], organizationId: string): Promise<TransportStudent[]>;
  findVehicleById(id: string): Promise<TransportVehicle | null>;
  listOtherActiveRoutesOnVehicle(
    vehicleId: string,
    exceptRouteId: string,
    organizationId: string,
  ): Promise<TransportRoute[]>;
  countStopsByRouteIds(routeIds: string[]): Promise<Map<string, number>>;
  syncSchoolRouteCount(schoolId: string): Promise<void>;
  syncVehicleRouteCount(vehicleId: string): Promise<void>;

  listTripsOnDate(query: TransportListTripsQuery): Promise<{ rows: TransportTrip[]; total: number }>;
  findTripById(id: string, withStops?: boolean): Promise<TransportTrip | null>;
  updateTrip(id: string, patch: TransportTripPatch): Promise<TransportTrip>;
  findVehicleInOrg(id: string, organizationId: string): Promise<TransportVehicle | null>;
  findDriverInOrg(id: string, organizationId: string): Promise<{ id: string } | null>;
  updateStopEvent(id: string, patch: TransportStopEventPatch): Promise<void>;
  listOpenTrips(): Promise<TransportTrip[]>;

  listActiveSchools(): Promise<TransportSchool[]>;
  findSchoolById(id: string): Promise<TransportSchool | null>;
  listHolidaysForSchool(schoolId: string): Promise<TransportHoliday[]>;
  listActiveRoutesAtSchool(schoolId: string): Promise<TransportRoute[]>;
  findTripOnRouteDate(routeId: string, tripDate: string): Promise<{ id: string } | null>;
  insertScheduledTrip(input: TransportScheduledTripInsert): Promise<{ id: string }>;
  insertTripStopEvents(events: TransportTripEventInsert[]): Promise<void>;
  listStaffOnVehicle(vehicleId: string): Promise<TransportVehicleStaff[]>;

  findStopByName(schoolId: string, name: string): Promise<TransportStop | null>;
  findVehicleByRegistration(
    organizationId: string,
    registrationNumber: string,
  ): Promise<TransportVehicle | null>;
  findRouteByCode(schoolId: string, code: string): Promise<TransportRoute | null>;
  countRouteStops(routeId: string): Promise<number>;
  insertRouteStops(stops: (TransportRouteStopReplace & { routeId: string })[]): Promise<void>;
  findHolidayOnDate(schoolId: string, date: string): Promise<{ id: string } | null>;
  insertHoliday(input: {
    schoolId: string;
    date: string;
    name: string;
    suspendsTransport: boolean;
  }): Promise<void>;
  findStudentByAdmission(schoolId: string, admissionNo: string): Promise<{ id: string } | null>;
  findActiveStudentAssignment(studentId: string): Promise<TransportStudentAssignment & { id: string } | null>;
  updateStudentAssignment(
    id: string,
    patch: {
      pickupRouteId: string;
      dropRouteId: string;
      pickupStopId: string;
      dropStopId: string;
    },
  ): Promise<void>;
}
