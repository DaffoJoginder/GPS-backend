export const FIELD_STORE = Symbol('FIELD_STORE');

export type FieldStopEvent = {
  stopId: string;
  name: string;
  sequence: number;
  scheduledAt: Date;
  status: string;
  latitude: number | null;
  longitude: number | null;
};

export type FieldTrip = {
  id: string;
  organizationId: string;
  schoolId: string;
  status: string;
  tripDate: string;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  vehicleId: string | null;
  driverId: string | null;
  attendantId: string | null;
  routeId: string;
  vehicleRegistration: string | null;
  routeCode: string | null;
  routeName: string | null;
  routeDirection: 'PICKUP' | 'DROP' | string;
  stopEvents: FieldStopEvent[];
};

export type FieldStaffRow = {
  vehicleId: string;
  userId: string;
  assignmentRole: 'PRIMARY' | 'BACKUP';
};

export type FieldLiveStatus = {
  lat: number | null;
  lng: number | null;
  speedKmph: number | null;
  heading: number | null;
  recordedAt: Date | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface FieldStore {
  findTripsOnDate(organizationId: string, date: string): Promise<FieldTrip[]>;
  findTripById(tripId: string, withStops: boolean): Promise<FieldTrip | null>;
  findStaffOnVehicles(vehicleIds: string[]): Promise<FieldStaffRow[]>;
  findLiveStatus(vehicleId: string): Promise<FieldLiveStatus | null>;
  findSchoolTimezone(schoolId: string): Promise<string | null>;
  findVehicleByRegistration(registrationNumber: string): Promise<{ id: string; registrationNumber: string } | null>;
  findUserByEmail(email: string): Promise<{ id: string } | null>;
  findStaffAssignment(vehicleId: string, userId: string): Promise<FieldStaffRow | null>;
  createBackupStaff(input: { vehicleId: string; userId: string; validFrom: string }): Promise<void>;
  findTripsForVehicleOnDate(vehicleId: string, date: string): Promise<{ id: string; driverId: string | null; attendantId: string | null }[]>;
  assignTripCrew(tripId: string, patch: { driverId?: string; attendantId?: string }): Promise<void>;
}
