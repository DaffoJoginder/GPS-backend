import type { AttendanceEvent } from '../utils/attendance.util.js';

export const STUDENTS_STORE = Symbol('STUDENTS_STORE');

export type StudentsStatus = 'ACTIVE' | 'LEFT';

export type StudentsStudent = {
  id: string;
  organizationId: string;
  schoolId: string;
  admissionNo: string;
  firstName: string;
  lastName: string | null;
  className: string;
  section: string | null;
  photoUrl: string | null;
  status: StudentsStatus;
};

export type StudentsGuardianLink = {
  id: string;
  studentId: string;
  userId: string;
  relation: 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';
  isPrimary: boolean;
  receivesAlerts: boolean;
  user?: { name: string; phone: string | null };
};

export type StudentsTransport = {
  id: string;
  studentId: string;
  pickupRouteId: string;
  pickupStopId: string;
  dropRouteId: string;
  dropStopId: string;
  validFrom: string;
  validTo: string | null;
  pickupRouteCode?: string;
  pickupRouteName?: string;
  pickupStopName?: string;
  dropRouteCode?: string;
  dropRouteName?: string;
  dropStopName?: string;
};

export type StudentsSchool = {
  id: string;
  organizationId: string;
};

export type StudentsUser = {
  id: string;
  organizationId: string;
  name: string;
  phone: string | null;
};

export type StudentsRoute = {
  id: string;
  schoolId: string;
  code: string;
};

export type StudentsRouteStop = {
  stopId: string;
  sequence: number;
  name?: string;
};

export type StudentsTrip = {
  id: string;
  organizationId: string;
  routeId: string;
  vehicleId: string | null;
  driverId: string | null;
  attendantId: string | null;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  route: { direction: 'PICKUP' | 'DROP'; name?: string } | null;
};

export type StudentsAttendance = {
  studentId: string;
  event: AttendanceEvent;
};

export type StudentsImportJob = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  jobType: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  progress: number;
  totalRows: number;
  committed: number;
  failed: number;
  errorCsv: string | null;
};

export type StudentsListQuery = {
  organizationId: string;
  schoolIds?: string[];
  schoolId?: string;
  guardianStudentIds?: string[];
  activeOnly?: boolean;
  status?: StudentsStatus;
  className?: string;
  search?: string;
  routeId?: string;
  stopId?: string;
  sortField: 'firstName' | 'admissionNo' | 'className' | 'createdAt';
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type StudentsStudentInsert = {
  organizationId: string;
  schoolId: string;
  admissionNo: string;
  firstName: string;
  lastName: string | null;
  className: string;
  section: string | null;
  photoUrl?: string | null;
  status: StudentsStatus;
};

export type StudentsStudentPatch = Partial<{
  firstName: string;
  lastName: string | null;
  className: string;
  section: string | null;
  photoUrl: string | null;
  status: StudentsStatus;
}>;

export type StudentsParentInsert = {
  organizationId: string;
  name: string;
  phone: string;
  permissions: string[];
};

export type StudentsGuardianInsert = {
  studentId: string;
  userId: string;
  relation: 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';
  isPrimary: boolean;
  receivesAlerts: boolean;
};

export type StudentsGuardianPatch = Partial<{
  relation: 'FATHER' | 'MOTHER' | 'GUARDIAN' | 'OTHER';
  isPrimary: boolean;
  receivesAlerts: boolean;
}>;

export type StudentsTransportInsert = {
  studentId: string;
  pickupRouteId: string;
  pickupStopId: string;
  dropRouteId: string;
  dropStopId: string;
  validFrom: string;
  validTo: string | null;
};

export type StudentsAttendanceInsert = {
  organizationId: string;
  tripId: string;
  studentId: string;
  stopId: string | null;
  event: AttendanceEvent;
  markedAt: Date;
  lat: number | null;
  lng: number | null;
  markedBy: string;
};

export type StudentsImportJobInsert = {
  organizationId: string;
  schoolId: string;
  totalRows: number;
  failed: number;
};

export type StudentsImportJobComplete = {
  committed: number;
  failed: number;
  errorCsv: string;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface StudentsStore {
  listStudents(query: StudentsListQuery): Promise<{ rows: StudentsStudent[]; total: number }>;
  findStudentById(id: string): Promise<StudentsStudent | null>;
  listGuardianUserIds(studentId: string): Promise<string[]>;
  listGuardianStudentIds(userId: string): Promise<string[]>;
  findSchoolInOrg(schoolId: string, organizationId: string): Promise<StudentsSchool | null>;
  findStudentByAdmission(schoolId: string, admissionNo: string): Promise<StudentsStudent | null>;
  insertStudent(input: StudentsStudentInsert): Promise<StudentsStudent>;
  updateStudent(id: string, patch: StudentsStudentPatch): Promise<StudentsStudent>;
  upsertSchoolProfile(student: StudentsStudent): Promise<void>;
  syncSchoolStudentCount(schoolId: string): Promise<number>;
  countActiveStudentsInOrg(organizationId: string): Promise<number>;
  findStudentPlanLimit(organizationId: string): Promise<number | null>;
  listGuardianExtras(studentIds: string[]): Promise<StudentsGuardianLink[]>;
  listActiveTransportExtras(studentIds: string[]): Promise<StudentsTransport[]>;

  listGuardiansForStudent(studentId: string): Promise<StudentsGuardianLink[]>;
  findUserByPhone(organizationId: string, phone: string): Promise<StudentsUser | null>;
  insertParentUser(input: StudentsParentInsert): Promise<StudentsUser>;
  findGuardianLink(studentId: string, userId: string): Promise<StudentsGuardianLink | null>;
  insertGuardianLink(input: StudentsGuardianInsert): Promise<StudentsGuardianLink>;
  updateGuardianLink(id: string, patch: StudentsGuardianPatch): Promise<void>;
  clearPrimaryGuardians(studentId: string): Promise<void>;
  hasActiveTransport(studentId: string): Promise<boolean>;
  findGuardianLinkWithUser(id: string): Promise<StudentsGuardianLink | null>;
  deleteGuardianLink(id: string): Promise<void>;

  findActiveTransport(studentId: string): Promise<StudentsTransport | null>;
  findRouteById(id: string): Promise<StudentsRoute | null>;
  listStopIdsOnRoute(routeId: string): Promise<string[]>;
  closeActiveAssignments(studentId: string, validTo: string): Promise<void>;
  insertTransportAssignment(input: StudentsTransportInsert): Promise<StudentsTransport>;

  findTripForBoarding(tripId: string): Promise<StudentsTrip | null>;
  listRouteStops(routeId: string): Promise<StudentsRouteStop[]>;
  listActiveAssignmentsOnRoute(
    routeId: string,
    direction: 'PICKUP' | 'DROP',
  ): Promise<{ studentId: string; pickupStopId: string; dropStopId: string }[]>;
  listActiveStudentsByIds(ids: string[]): Promise<StudentsStudent[]>;
  findVehicleSeating(vehicleId: string): Promise<number | null>;
  listAttendanceEvents(tripId: string): Promise<StudentsAttendance[]>;
  findStudentInOrg(id: string, organizationId: string): Promise<StudentsStudent | null>;
  listStudentAttendanceOnTrip(tripId: string, studentId: string): Promise<StudentsAttendance[]>;
  insertAttendanceMark(input: StudentsAttendanceInsert): Promise<void>;

  insertImportJob(input: StudentsImportJobInsert): Promise<StudentsImportJob>;
  completeImportJob(id: string, patch: StudentsImportJobComplete): Promise<StudentsImportJob>;
  findImportJob(id: string, organizationId?: string): Promise<StudentsImportJob | null>;
  findRouteByCode(schoolId: string, code: string): Promise<StudentsRoute | null>;
  findRouteStopByName(
    routeId: string,
    stopName: string,
  ): Promise<{ routeId: string; stopId: string } | null>;

  findSchoolById(id: string): Promise<StudentsSchool | null>;
  listAssignmentsForStudent(studentId: string): Promise<StudentsTransport[]>;
}
