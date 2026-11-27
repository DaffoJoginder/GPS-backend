import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type { TenantPersona } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';

export const INDUSTRY_STORE = Symbol('INDUSTRY_STORE');

export type IndustryOrg = {
  id: string;
};

export type IndustrySite = {
  id: string;
};

export type IndustryUser = {
  id: string;
};

export type IndustryPassenger = {
  id: string;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface IndustryStore {
  ensureOrg(input: {
    slug: string;
    name: string;
    industry: Industry;
    contactEmail: string;
    planName: string;
    enabledModules: IndustryModule[];
  }): Promise<IndustryOrg>;
  ensureSite(input: {
    organizationId: string;
    id: string;
    name: string;
    code: string;
    address: string;
  }): Promise<IndustrySite>;
  ensureUser(input: {
    organizationId: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    persona: TenantPersona;
    scope: UserScope;
    passwordHash: string | null;
    permissions?: string[];
  }): Promise<IndustryUser>;
  assignSystemRole(input: {
    userId: string;
    roleName: string;
    scope: 'ORG' | 'SCHOOL';
    schoolIds: string[];
  }): Promise<void>;
  ensureVehicle(input: {
    organizationId: string;
    schoolId: string;
    registrationNumber: string;
    type: string;
    seatingCapacity: number;
  }): Promise<void>;
  ensureAllocatedDevice(organizationId: string, imei: string): Promise<void>;
  ensurePassenger(input: {
    organizationId: string;
    schoolId: string;
    admissionNo: string;
    firstName: string;
    lastName: string;
  }): Promise<IndustryPassenger>;
  ensureGuardianLink(studentId: string, userId: string): Promise<void>;
}
