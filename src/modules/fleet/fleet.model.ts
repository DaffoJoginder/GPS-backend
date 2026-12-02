export const VEHICLE_STATUSES = ["ACTIVE", "INACTIVE", "MAINTENANCE"] as const;
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

export const STAFF_KINDS = ["DRIVER", "ATTENDANT"] as const;
export type StaffKind = (typeof STAFF_KINDS)[number];

export const STAFF_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];

export const CREW_ROLES = ["PRIMARY", "BACKUP"] as const;
export type CrewRole = (typeof CREW_ROLES)[number];

/** Registration numbers are compared normalised: upper case, no spaces. */
export function normalizeRegistration(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "");
}

export const REGISTRATION_PATTERN = /^[A-Z0-9-]{3,20}$/;

/** A vehicle in MAINTENANCE (or INACTIVE) is skipped by trip generation (Phase 5). */
export function isAvailableForTrips(status: VehicleStatus): boolean {
  return status === "ACTIVE";
}

/** Whether a licence expiring on `expiry` (YYYY-MM-DD) has lapsed by `today` (YYYY-MM-DD). */
export function isLicenceExpired(
  expiry: string | null,
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  return expiry !== null && expiry < today;
}

export interface Vehicle {
  id: string;
  organization_id: string;
  site_id: string | null;
  registration_number: string;
  type: string;
  make: string | null;
  model: string | null;
  year: number | null;
  seating_capacity: number;
  colour: string | null;
  fuel: string | null;
  overspeed_limit_kmh: number | null;
  status: VehicleStatus;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** A tracker as the tenant sees it (the platform owns the inventory). */
export interface OrgDevice {
  id: string;
  organization_id: string;
  imei: string;
  sim_number: string | null;
  protocol: string;
  model: string;
  status: "ALLOCATED" | "INSTALLED" | "FAULTY" | "RETIRED";
}

export interface VehicleDevice {
  id: string;
  organization_id: string;
  vehicle_id: string;
  device_id: string;
  installed_at: Date;
  removed_at: Date | null;
  installed_by: string | null;
  removed_by: string | null;
}

export type VehicleDeviceWithImei = VehicleDevice & { imei: string };

export interface StaffProfile {
  id: string;
  organization_id: string;
  site_id: string | null;
  user_id: string | null;
  kind: StaffKind;
  name: string;
  phone: string;
  email: string | null;
  status: StaffStatus;
  licence_number: string | null;
  licence_expiry: string | null;
  joining_date: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  /** Uploaded photo (files, purpose STAFF_PHOTO). */
  photo_file_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface VehicleStaff {
  id: string;
  organization_id: string;
  vehicle_id: string;
  staff_id: string;
  role: CrewRole;
  valid_from: string;
  valid_to: string | null;
  created_at: Date;
}

export type CrewRow = VehicleStaff &
  Pick<StaffProfile, "name" | "kind" | "phone" | "licence_expiry">;

export type StaffVehicleRow = VehicleStaff & { registration_number: string };

export interface SiteRef {
  id: string;
  name: string;
}

export interface VehicleListItem {
  id: string;
  registrationNumber: string;
  type: string;
  make: string | null;
  model: string | null;
  status: VehicleStatus;
  seatingCapacity: number;
  site: SiteRef | null;
  device: { id: string; imei: string; installedAt: string } | null;
  driver: { id: string; name: string } | null;
  staffCount: number;
  createdAt: string;
}

export interface VehicleDetail extends VehicleListItem {
  year: number | null;
  colour: string | null;
  fuel: string | null;
  overspeedLimitKmh: number | null;
  updatedAt: string;
}

export interface InstallView {
  id: string;
  deviceId: string;
  imei: string;
  installedAt: string;
  removedAt: string | null;
}

export interface OrgDeviceView {
  id: string;
  imei: string;
  protocol: string;
  model: string;
  simNumber: string | null;
  status: OrgDevice["status"];
  vehicle: { id: string; registrationNumber: string } | null;
}

export interface StaffView {
  id: string;
  kind: StaffKind;
  name: string;
  phone: string;
  email: string | null;
  status: StaffStatus;
  site: SiteRef | null;
  userId: string | null;
  licenceNumber: string | null;
  licenceExpiry: string | null;
  licenceExpired: boolean;
  joiningDate: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  /** Uploaded photo; its bytes are at GET /api/files/:id/content. */
  photoFileId: string | null;
  createdAt: string;
}

export interface StaffDetail extends StaffView {
  vehicles: {
    vehicleId: string;
    registrationNumber: string;
    role: CrewRole;
    validFrom: string;
    validTo: string | null;
  }[];
}

export interface CrewView {
  staffId: string;
  name: string;
  kind: StaffKind;
  phone: string;
  role: CrewRole;
  validFrom: string;
  validTo: string | null;
  licenceExpired: boolean;
}

export function toCrewView(row: CrewRow): CrewView {
  return {
    staffId: row.staff_id,
    name: row.name,
    kind: row.kind,
    phone: row.phone,
    role: row.role,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    licenceExpired: isLicenceExpired(row.licence_expiry),
  };
}

export function toInstallView(row: VehicleDeviceWithImei): InstallView {
  return {
    id: row.id,
    deviceId: row.device_id,
    imei: row.imei,
    installedAt: row.installed_at.toISOString(),
    removedAt: row.removed_at?.toISOString() ?? null,
  };
}

export function toStaffView(
  row: StaffProfile,
  site: SiteRef | null,
): StaffView {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    phone: row.phone,
    email: row.email,
    status: row.status,
    site,
    userId: row.user_id,
    licenceNumber: row.licence_number,
    licenceExpiry: row.licence_expiry,
    licenceExpired: isLicenceExpired(row.licence_expiry),
    joiningDate: row.joining_date,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    photoFileId: row.photo_file_id ?? null,
    createdAt: row.created_at.toISOString(),
  };
}
