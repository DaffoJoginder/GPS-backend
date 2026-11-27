import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { modulesForIndustry, type Industry } from '../../../common/constants/industry.constants.js';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { PasswordService } from '../../auth/services/password.service.js';
import { AbilityService } from '../../access/services/ability.service.js';
import { INDUSTRY_STORE, type IndustryStore } from '../persistence/industry.store.js';

const DEMO_PASSWORD = 'Sch00lBus!';
const SHUTTLE_SITE_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const FLEET_SITE_ID = 'c3d4e5f6-a7b8-4c9d-0e1f-2a3b4c5d6e7f';

@Injectable()
export class IndustryBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(IndustryBootstrapService.name);

  constructor(
    @Inject(INDUSTRY_STORE) private readonly store: IndustryStore,
    private readonly passwords: PasswordService,
    private readonly abilities: AbilityService,
  ) {}

  async onModuleInit() {
    if (!isDemoSeedEnabled()) return;
    const passwordHash = await this.passwords.hash(DEMO_PASSWORD);
    await this.seedShuttle(passwordHash);
    await this.seedFleet(passwordHash);
  }

  private async seedShuttle(passwordHash: string) {
    const org = await this.ensureOrg({
      slug: 'metro-shuttle',
      name: 'Metro Corporate Shuttle',
      industry: 'SHUTTLE',
      contactEmail: 'ops@metroshuttle.com',
      planName: 'Shuttle',
    });
    const site = await this.store.ensureSite({
      organizationId: org.id,
      id: SHUTTLE_SITE_ID,
      name: 'Cyber Hub Campus',
      code: 'CAMPUS_A',
      address: 'Cyber Hub, Gurugram',
    });
    const oa = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Neha Kapoor',
      email: 'neha@metroshuttle.com',
      persona: 'OA',
      scope: 'ORG',
      passwordHash,
      permissions: Object.values(TenantPermissions),
    });
    const siteAdmin = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Vikram Rao',
      email: 'vikram@metroshuttle.com',
      persona: 'site_admin',
      scope: 'SCHOOL',
      passwordHash,
    });
    const tm = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Deepak Nair',
      email: 'deepak@metroshuttle.com',
      persona: 'TM',
      scope: 'SCHOOL',
      passwordHash,
    });
    const driver = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Raj Patel',
      email: 'raj@metroshuttle.com',
      phone: '+919821110001',
      persona: 'DR',
      scope: 'SCHOOL',
      passwordHash,
    });
    const rider = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Anita Rider',
      email: null,
      phone: '+919820000001',
      persona: 'rider',
      scope: 'ORG',
      passwordHash: null,
      permissions: [TenantPermissions.TRACKING_LIVE],
    });

    await this.store.assignSystemRole({ userId: oa.id, roleName: 'Org Admin', scope: 'ORG', schoolIds: [] });
    await this.store.assignSystemRole({
      userId: siteAdmin.id,
      roleName: 'School Admin',
      scope: 'SCHOOL',
      schoolIds: [site.id],
    });
    await this.store.assignSystemRole({
      userId: tm.id,
      roleName: 'Transport Manager',
      scope: 'SCHOOL',
      schoolIds: [site.id],
    });
    await this.store.assignSystemRole({
      userId: driver.id,
      roleName: 'Driver',
      scope: 'SCHOOL',
      schoolIds: [site.id],
    });
    await this.store.assignSystemRole({ userId: rider.id, roleName: 'Parent', scope: 'ORG', schoolIds: [] });

    await this.store.ensureVehicle({
      organizationId: org.id,
      schoolId: site.id,
      registrationNumber: 'HR26AB1001',
      type: 'VAN',
      seatingCapacity: 14,
    });
    await this.store.ensureAllocatedDevice(org.id, '356938035643810');
    const passenger = await this.store.ensurePassenger({
      organizationId: org.id,
      schoolId: site.id,
      admissionNo: 'EMP-1001',
      firstName: 'Rohan',
      lastName: 'Mehta',
    });
    if (rider) {
      await this.store.ensureGuardianLink(passenger.id, rider.id);
    }

    for (const user of [oa, siteAdmin, tm, driver, rider]) {
      await this.abilities.syncDenormalized(user.id);
    }
    logSeed(this.logger, 'Seeded shuttle org metro-shuttle — neha@metroshuttle.com / Sch00lBus!');
  }

  private async seedFleet(passwordHash: string) {
    const org = await this.ensureOrg({
      slug: 'apex-fleet',
      name: 'Apex Logistics',
      industry: 'FLEET',
      contactEmail: 'ops@apexfleet.com',
      planName: 'Fleet',
    });
    const site = await this.store.ensureSite({
      organizationId: org.id,
      id: FLEET_SITE_ID,
      name: 'Gurgaon Depot',
      code: 'DEPOT_A',
      address: 'Udyog Vihar, Gurugram',
    });
    const oa = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Kiran Bose',
      email: 'kiran@apexfleet.com',
      persona: 'OA',
      scope: 'ORG',
      passwordHash,
      permissions: Object.values(TenantPermissions),
    });
    const tm = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Sanjay Iyer',
      email: 'sanjay@apexfleet.com',
      persona: 'TM',
      scope: 'SCHOOL',
      passwordHash,
    });
    const driver = await this.store.ensureUser({
      organizationId: org.id,
      name: 'Hari Singh',
      email: 'hari@apexfleet.com',
      phone: '+919831110002',
      persona: 'DR',
      scope: 'SCHOOL',
      passwordHash,
    });

    await this.store.assignSystemRole({ userId: oa.id, roleName: 'Org Admin', scope: 'ORG', schoolIds: [] });
    await this.store.assignSystemRole({
      userId: tm.id,
      roleName: 'Transport Manager',
      scope: 'SCHOOL',
      schoolIds: [site.id],
    });
    await this.store.assignSystemRole({
      userId: driver.id,
      roleName: 'Driver',
      scope: 'SCHOOL',
      schoolIds: [site.id],
    });
    await this.store.ensureVehicle({
      organizationId: org.id,
      schoolId: site.id,
      registrationNumber: 'HR55CD2001',
      type: 'TRUCK',
      seatingCapacity: 2,
    });
    await this.store.ensureAllocatedDevice(org.id, '356938035643811');

    for (const user of [oa, tm, driver]) {
      await this.abilities.syncDenormalized(user.id);
    }
    logSeed(this.logger, 'Seeded fleet org apex-fleet — kiran@apexfleet.com / Sch00lBus!');
  }

  private ensureOrg(input: {
    slug: string;
    name: string;
    industry: Industry;
    contactEmail: string;
    planName: string;
  }) {
    return this.store.ensureOrg({
      ...input,
      enabledModules: modulesForIndustry(input.industry),
    });
  }
}
