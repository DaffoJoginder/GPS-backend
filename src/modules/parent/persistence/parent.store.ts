export const PARENT_STORE = Symbol('PARENT_STORE');

export type ParentStudent = {
  id: string;
  organizationId: string;
  schoolId: string;
  firstName: string;
  lastName: string | null;
  admissionNo: string;
  className: string | null;
  section: string | null;
  status: string;
};

export type ParentAssignment = {
  studentId: string;
  pickupRouteId: string;
  pickupStopId: string | null;
  dropRouteId: string;
  dropStopId: string | null;
  pickupRoute: { id: string; code: string; name: string } | null;
  pickupStop: { id: string; name: string } | null;
  dropRoute: { id: string; code: string; name: string } | null;
  dropStop: { id: string; name: string } | null;
};

export type ParentStopEvent = {
  stopId: string;
  name: string;
  sequence: number;
  status: string;
  latitude: number | null;
  longitude: number | null;
};

export type ParentTrip = {
  id: string;
  status: string;
  startedAt: Date | null;
  plannedStart: Date | null;
  vehicleId: string | null;
  driverId: string | null;
  route: { id: string; code: string; name: string; direction: string } | null;
  vehicle: { id: string; registrationNumber: string } | null;
  driver: { name: string; phone: string | null } | null;
  stopEvents: ParentStopEvent[];
};

export type ParentLiveStatus = {
  lat: number | null;
  lng: number | null;
  speedKmph: number | null;
  heading: number | null;
  recordedAt: Date | null;
};

export type ParentDriver = {
  name: string;
  phone: string | null;
};

export type ParentOrg = {
  defaultSettings: { showDriverPhone?: boolean } | null;
  contactPhone: string | null;
};

export type ParentSchool = {
  contacts: { phone?: string } | null;
};

export type ParentUser = {
  id: string;
  name: string;
  phone: string | null;
  preferredLanguage: string | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface ParentStore {
  findLinkedActiveStudents(userId: string): Promise<ParentStudent[]>;
  findGuardianLink(userId: string, studentId: string): Promise<{ studentId: string } | null>;
  findActiveStudent(studentId: string): Promise<ParentStudent | null>;
  findCurrentAssignment(studentId: string): Promise<ParentAssignment | null>;
  findActiveTripForRoutes(routeIds: string[]): Promise<ParentTrip | null>;
  findNextScheduledTripForRoutes(routeIds: string[]): Promise<ParentTrip | null>;
  findLiveStatus(vehicleId: string): Promise<ParentLiveStatus | null>;
  findPrimaryDriver(vehicleId: string): Promise<ParentDriver | null>;
  findOrganization(id: string): Promise<ParentOrg | null>;
  findSchool(id: string): Promise<ParentSchool | null>;
  requireUser(id: string): Promise<ParentUser>;
  updateUserLanguage(id: string, preferredLanguage: string): Promise<void>;
}
