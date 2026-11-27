import type { DeviceProtocol, DeviceStatus } from '../../../common/constants/platform.constants.js';
import type { TenantPersona, UserStatus } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';
import type { VehicleStatus } from '../utils/vehicle-status.util.js';

export const FLEET_STORE = Symbol('FLEET_STORE');

export type FleetStaffRole = 'DRIVER' | 'ATTENDANT';
export type FleetAssignmentRole = 'PRIMARY' | 'BACKUP';

export type FleetVehicle = {
  id: string;
  organizationId: string;
  schoolId: string | null;
  registrationNumber: string;
  type: string;
  make: string | null;
  model: string | null;
  year: number | null;
  seatingCapacity: number;
  colour: string | null;
  fuel: string | null;
  overspeedLimitKmh: number | null;
  status: VehicleStatus;
  routes: number;
  createdAt: Date;
};

export type FleetVehicleInstall = {
  vehicleId: string;
  deviceId: string;
  imei: string;
};

export type FleetVehicleStaffRow = {
  vehicleId: string;
  userId: string;
  name: string;
  assignmentRole: FleetAssignmentRole;
  validFrom: string;
  validTo: string | null;
};

export type FleetStaffUser = {
  id: string;
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
};

export type FleetStaffProfile = {
  userId: string;
  role: FleetStaffRole;
  licenceNumber: string | null;
  licenceExpiry: string | null;
  joiningDate: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  user: FleetStaffUser;
};

export type FleetStaffVehicleAssignment = {
  vehicleId: string;
  registrationNumber: string | undefined;
  assignmentRole: FleetAssignmentRole;
  validFrom: string;
  validTo: string | null;
};

export type FleetVehicleAssignmentPublic = {
  staffUserId: string;
  name: string | undefined;
  role: FleetAssignmentRole;
  validFrom: string;
  validTo: string | null;
};

export type FleetDevice = {
  id: string;
  imei: string;
  simNumber: string | null;
  protocol: DeviceProtocol;
  model: string;
  status: DeviceStatus;
  organizationId: string | null;
};

export type FleetInstallHistoryRow = {
  deviceId: string;
  imei: string | null;
  installedAt: Date;
  removedAt: Date | null;
};

export type FleetOpenInstall = {
  id: string;
  vehicleId: string;
  deviceId: string;
  imei: string | null;
  deviceStatus: DeviceStatus | null;
};

export type FleetListVehiclesQuery = {
  organizationId: string;
  status?: VehicleStatus;
  registrationContains?: string;
  schoolIds?: string[];
  schoolId?: string;
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type FleetVehicleInsert = {
  organizationId: string;
  schoolId: string | null;
  registrationNumber: string;
  type: string;
  make: string | null;
  model: string | null;
  year: number | null;
  seatingCapacity: number;
  colour: string | null;
  fuel: string | null;
  overspeedLimitKmh: number | null;
  status: VehicleStatus;
};

export type FleetVehiclePatch = Partial<{
  type: string;
  make: string | null;
  model: string | null;
  year: number | null;
  seatingCapacity: number;
  colour: string | null;
  fuel: string | null;
  overspeedLimitKmh: number | null;
  status: VehicleStatus;
  schoolId: string | null;
}>;

export type FleetListStaffQuery = {
  organizationId: string;
  selfUserId?: string;
  schoolIds?: string[];
  role?: FleetStaffRole;
  search?: string;
  sortField: 'name' | 'createdAt';
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type FleetStaffUserInsert = {
  organizationId: string;
  name: string;
  email: string | null;
  phone: string;
  passwordHash: string | null;
  status: UserStatus;
  persona: TenantPersona;
  scope: UserScope;
  schoolIds: string[];
};

export type FleetStaffProfileInsert = {
  userId: string;
  role: FleetStaffRole;
  licenceNumber: string | null;
  licenceExpiry: string | null;
  joiningDate: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
};

export type FleetStaffUserPatch = Partial<{
  name: string;
  email: string | null;
  phone: string;
}>;

export type FleetStaffProfilePatch = Partial<{
  licenceNumber: string | null;
  licenceExpiry: string | null;
  joiningDate: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
}>;

export type FleetVehicleStaffReplace = {
  userId: string;
  assignmentRole: FleetAssignmentRole;
  validFrom: string;
  validTo: string | null;
};

export type FleetListDevicesQuery = {
  organizationId: string;
  imeiContains?: string;
  sortField: string;
  sortDirection: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type FleetDeviceInsert = {
  imei: string;
  simNumber: string;
  protocol: DeviceProtocol;
  model: string;
  status: DeviceStatus;
  organizationId: string;
};

export type FleetInstallResult = {
  installedAt: Date;
  deviceId: string;
  imei: string;
  evictedImei: string | null;
  evictedDeviceId: string | null;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface FleetStore {
  listVehicles(query: FleetListVehiclesQuery): Promise<{ rows: FleetVehicle[]; total: number }>;
  findVehicleById(id: string): Promise<FleetVehicle | null>;
  hasRegistration(organizationId: string, registrationNumber: string): Promise<boolean>;
  insertVehicle(input: FleetVehicleInsert): Promise<FleetVehicle>;
  updateVehicle(id: string, patch: FleetVehiclePatch): Promise<FleetVehicle>;
  deleteVehicle(id: string): Promise<void>;
  findOpenInstallOnVehicle(vehicleId: string): Promise<FleetOpenInstall | null>;
  countVehiclesInOrg(organizationId: string): Promise<number>;
  findVehiclePlanLimit(organizationId: string): Promise<number | null>;
  findSchoolInOrg(schoolId: string, organizationId: string): Promise<{ id: string } | null>;
  syncSchoolVehicleCount(schoolId: string): Promise<void>;
  listActiveInstallsForVehicles(vehicleIds: string[]): Promise<FleetVehicleInstall[]>;
  listStaffOnVehicles(vehicleIds: string[]): Promise<FleetVehicleStaffRow[]>;

  listStaff(query: FleetListStaffQuery): Promise<{ rows: FleetStaffProfile[]; total: number }>;
  findStaffProfile(userId: string): Promise<FleetStaffProfile | null>;
  listAssignmentsForStaff(userId: string): Promise<FleetStaffVehicleAssignment[]>;
  findUserByPhone(organizationId: string, phone: string): Promise<FleetStaffUser | null>;
  insertStaffUser(input: FleetStaffUserInsert): Promise<FleetStaffUser>;
  insertStaffProfile(input: FleetStaffProfileInsert): Promise<void>;
  updateStaffUser(id: string, patch: FleetStaffUserPatch): Promise<FleetStaffUser>;
  updateStaffProfile(userId: string, patch: FleetStaffProfilePatch): Promise<void>;
  listAssignmentsOnVehicle(vehicleId: string): Promise<FleetVehicleAssignmentPublic[]>;
  findStaffProfilesByUserIds(userIds: string[]): Promise<FleetStaffProfile[]>;
  replaceVehicleStaff(vehicleId: string, assignments: FleetVehicleStaffReplace[]): Promise<void>;
  assignSystemStaffRole(
    userId: string,
    roleName: string,
    scope: UserScope,
    schoolIds: string[],
  ): Promise<void>;

  listDevices(query: FleetListDevicesQuery): Promise<{ rows: FleetDevice[]; total: number }>;
  findDeviceById(id: string): Promise<FleetDevice | null>;
  findActiveInstallWithVehicle(
    deviceId: string,
  ): Promise<{ vehicleId: string; registrationNumber: string | undefined } | null>;
  installDeviceOnVehicle(vehicleId: string, deviceId: string): Promise<FleetInstallResult>;
  uninstallDeviceFromVehicle(installId: string, deviceId: string): Promise<void>;
  listInstallHistory(vehicleId: string): Promise<FleetInstallHistoryRow[]>;

  findOrganizationBySlug(slug: string): Promise<{ id: string } | null>;
  findDeviceByImei(imei: string): Promise<FleetDevice | null>;
  insertDevice(input: FleetDeviceInsert): Promise<FleetDevice>;
  allocateDeviceToOrg(deviceId: string, organizationId: string, status: DeviceStatus): Promise<void>;
  findVehicleByRegistration(
    organizationId: string,
    registrationNumber: string,
  ): Promise<FleetVehicle | null>;
  findOpenInstallOnDevice(deviceId: string): Promise<{ vehicleId: string } | null>;
  markDeviceInstalled(deviceId: string): Promise<void>;
  insertVehicleInstall(vehicleId: string, deviceId: string): Promise<void>;
  hasVehicleStaffLink(vehicleId: string, userId: string): Promise<boolean>;
  insertVehicleStaffLink(input: FleetVehicleStaffReplace & { vehicleId: string }): Promise<void>;
  findUserByEmail(organizationId: string, email: string): Promise<FleetStaffUser | null>;
  hasStaffProfile(userId: string): Promise<boolean>;
  hasUserRole(userId: string, roleName: string): Promise<boolean>;
  assignSystemStaffRoleIfMissing(
    userId: string,
    roleName: string,
    scope: UserScope,
    schoolIds: string[],
  ): Promise<boolean>;
}
