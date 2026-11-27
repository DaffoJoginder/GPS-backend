import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type {
  DeviceProtocol,
  DeviceStatus,
  OrgStatus,
  PlatformUserRole,
  SubscriptionCycle,
} from '../../../common/constants/platform.constants.js';
import type { UserStatus } from '../../../common/constants/user.constants.js';

export const PLATFORM_STORE = Symbol('PLATFORM_STORE');

export type PlatformSortPage = {
  field: string;
  direction: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type PlatformPlanLimits = {
  schools: number;
  vehicles: number;
  students: number;
  users: number;
  smsCredits: number;
  retentionDays: number;
};

export type PlatformOrg = {
  id: string;
  name: string;
  slug: string;
  industry: Industry;
  enabledModules: IndustryModule[];
  status: OrgStatus;
  contactEmail: string | null;
  contactPhone: string | null;
  statusReason: string | null;
  createdAt: Date;
};

export type PlatformPlan = {
  id: string;
  name: string;
  industry: Industry | null;
  limits: PlatformPlanLimits;
  featureKeys: string[];
  isActive: boolean;
  createdAt: Date;
};

export type PlatformSubscription = {
  id: string;
  planId: string;
  planName: string | null;
  cycle: SubscriptionCycle;
  kind: 'TRIAL' | 'PAID';
  status: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'PAST_DUE' | 'SUSPENDED' | 'EXPIRED';
  startDate: string;
  endDate: string | null;
  graceEndsAt: string | null;
};

export type PlatformDevice = {
  id: string;
  imei: string;
  simNumber: string | null;
  protocol: DeviceProtocol;
  model: string;
  status: DeviceStatus;
  organizationId: string | null;
  createdAt: Date;
};

export type PlatformUser = {
  id: string;
  name: string;
  email: string;
  role: PlatformUserRole;
  status: UserStatus;
  permissions: string[];
  tokenVersion: number;
  createdAt: Date;
};

export type CreateOrgWithTrialInput = {
  name: string;
  slug: string;
  industry: Industry;
  enabledModules: IndustryModule[];
  contactEmail: string | null;
  contactPhone: string | null;
  planId: string;
  trialStart: string;
  trialEnd: string;
  adminName: string;
  adminEmail: string;
  adminPhone: string | null;
  adminPermissions: string[];
  inviteTokenHash: string;
  inviteExpiresAt: Date;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface PlatformStore {
  listOrganizations(
    query: PlatformSortPage & { status?: OrgStatus; q?: string },
  ): Promise<{ rows: PlatformOrg[]; total: number }>;
  findOrgById(id: string): Promise<PlatformOrg | null>;
  orgSlugTaken(slug: string): Promise<boolean>;
  createOrgWithTrial(input: CreateOrgWithTrialInput): Promise<{
    organization: PlatformOrg;
    subscription: { id: string; cycle: SubscriptionCycle; startDate: string };
    admin: { id: string };
  }>;
  assignGlobalOrgAdminRole(userId: string): Promise<void>;
  updateOrg(
    id: string,
    patch: { name?: string; contactEmail?: string; contactPhone?: string | null },
  ): Promise<PlatformOrg>;
  saveOrgStatus(id: string, status: OrgStatus, statusReason: string | null): Promise<void>;
  bumpOrgUserTokens(organizationId: string): Promise<void>;
  purgeOrg(id: string): Promise<void>;
  findCancelledOrgsDueForPurge(cutoff: Date | null): Promise<{ id: string }[]>;
  countOrgDevices(organizationId: string): Promise<number>;
  findCurrentSubscription(organizationId: string): Promise<PlatformSubscription | null>;

  listPlans(query: PlatformSortPage & { q?: string }): Promise<{ rows: PlatformPlan[]; total: number }>;
  findPlanById(id: string): Promise<PlatformPlan | null>;
  createPlan(input: {
    name: string;
    limits: PlatformPlanLimits;
    featureKeys: string[];
    isActive: boolean;
  }): Promise<PlatformPlan>;
  updatePlan(
    id: string,
    patch: {
      name?: string;
      limits?: PlatformPlanLimits;
      featureKeys?: string[];
      isActive?: boolean;
    },
  ): Promise<PlatformPlan>;
  findOrgIdsOnPlan(planId: string): Promise<string[]>;
  countUsersInOrgs(organizationIds: string[]): Promise<number>;
  countDevicesInOrgs(organizationIds: string[]): Promise<number>;

  listDevices(
    query: PlatformSortPage & {
      status?: DeviceStatus;
      protocol?: DeviceProtocol;
      organizationId?: string;
      q?: string;
    },
  ): Promise<{ rows: PlatformDevice[]; total: number }>;
  imeiExists(imei: string): Promise<boolean>;
  createInStockDevice(input: {
    imei: string;
    simNumber: string | null;
    protocol: DeviceProtocol;
    model: string;
  }): Promise<PlatformDevice>;
  findDeviceByImei(imei: string): Promise<PlatformDevice | null>;
  findDeviceById(id: string): Promise<PlatformDevice | null>;
  allocateDevice(deviceId: string, organizationId: string): Promise<void>;
  returnDeviceToStock(deviceId: string): Promise<PlatformDevice>;

  listPlatformUsers(
    query: PlatformSortPage & { role?: PlatformUserRole; status?: UserStatus; q?: string },
  ): Promise<{ rows: PlatformUser[]; total: number }>;
  platformEmailTaken(email: string): Promise<boolean>;
  createPlatformUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: PlatformUserRole;
    permissions: string[];
  }): Promise<PlatformUser>;
  findPlatformUserById(id: string): Promise<PlatformUser | null>;
  updatePlatformUser(
    id: string,
    patch: {
      name?: string;
      email?: string;
      role?: PlatformUserRole;
      permissions?: string[];
      status?: UserStatus;
      tokenVersion?: number;
    },
  ): Promise<PlatformUser>;

  tenantStatusCounts(): Promise<Record<OrgStatus, number>>;
  deviceStatusCounts(): Promise<Record<DeviceStatus, number>>;
}
