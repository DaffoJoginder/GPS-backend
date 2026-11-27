import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PERMISSION_CATALOGUE } from '../../../common/constants/permission-catalogue.js';
import { SYSTEM_ROLES } from '../../../common/constants/rbac.constants.js';
import { SYSTEM_ROLE_PERMISSIONS } from '../../../common/constants/system-role-permissions.js';
import { MODULES_BY_INDUSTRY } from '../../../common/constants/industry.constants.js';
import { isDemoSeedEnabled } from '../../../common/utils/demo-seed.util.js';
import { logSeed } from '../../../common/utils/dev-log.util.js';
import { PasswordService } from '../../auth/services/password.service.js';
import { ACCESS_STORE, type AccessStore } from '../persistence/access.store.js';
import { AbilityService } from './ability.service.js';

const DEMO_PASSWORD = 'Sch00lBus!';
const SCHOOL_A_ID = '7f3d2a1b-9c8e-4d6f-b012-345678901234';
const SCHOOL_B_ID = 'a1b2c3d4-e5f6-4780-abcd-ef1234567890';

@Injectable()
export class AccessBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AccessBootstrapService.name);

  constructor(
    @Inject(ACCESS_STORE) private readonly store: AccessStore,
    private readonly passwords: PasswordService,
    private readonly abilities: AbilityService,
  ) {}

  async onModuleInit() {
    await this.seedCatalogue();
    await this.seedSystemRoles();
    if (!isDemoSeedEnabled()) return;
    await this.seedDpsIndustry();
    await this.seedDemoScope();
    const adminIds = await this.store.findUserIdsByPersona('OA');
    await Promise.all(adminIds.map((userId) => this.abilities.invalidate(userId)));
  }

  private async seedDpsIndustry() {
    const org = await this.store.findOrganizationBySlug('dps');
    if (!org) return;
    await this.store.updateOrganizationIndustry(org.id, 'SCHOOL', [...MODULES_BY_INDUSTRY.SCHOOL]);
  }

  private async seedCatalogue() {
    for (const entry of PERMISSION_CATALOGUE) {
      const { industryModule: _ignored, ...row } = entry;
      await this.store.upsertPermission(row);
    }
  }

  private async seedSystemRoles() {
    for (const name of SYSTEM_ROLES) {
      let role = await this.store.findSystemRoleByName(name);
      if (!role) {
        role = await this.store.createSystemRole(name);
      }
      await this.store.setRolePermissionCodes(role.id, [...SYSTEM_ROLE_PERMISSIONS[name]]);
    }
  }

  private async seedDemoScope() {
    const org = await this.store.findOrganizationBySlug('dps');
    if (!org) return;

    const schoolA = await this.ensureSchool(org.id, SCHOOL_A_ID, 'School A', 'SCH_A', 'DPS Main Campus, New Delhi');
    const schoolB = await this.ensureSchool(org.id, SCHOOL_B_ID, 'School B', 'SCH_B', 'DPS East Campus, New Delhi');
    void schoolB;

    const orgAdmin = await this.store.findSystemRoleByName('Org Admin');
    const schoolAdmin = await this.store.findSystemRoleByName('School Admin');
    const transportManager = await this.store.findSystemRoleByName('Transport Manager');
    const parent = await this.store.findSystemRoleByName('Parent');
    if (!orgAdmin || !schoolAdmin || !transportManager || !parent) return;

    const passwordHash = await this.passwords.hash(DEMO_PASSWORD);

    const priya = await this.store.findUserByOrgEmail(org.id, 'priya@dps.edu');
    if (priya) await this.ensureAssignment(priya.id, orgAdmin.id, 'ORG', []);

    const asha = await this.store.findUserByOrgPhone(org.id, '+919812345678');
    if (asha) await this.ensureAssignment(asha.id, parent.id, 'ORG', []);

    const kabir = await this.store.findUserByOrgEmail(org.id, 'kabir@dps.edu');
    if (kabir) await this.ensureAssignment(kabir.id, schoolAdmin.id, 'SCHOOL', [schoolA.id]);

    const meera = await this.ensureDemoUser(org.id, {
      name: 'Meera Shah',
      email: 'meera@dps.edu',
      persona: 'site_admin',
      passwordHash,
    });
    await this.ensureAssignment(meera.id, schoolAdmin.id, 'SCHOOL', [schoolA.id]);

    const ravi = await this.ensureDemoUser(org.id, {
      name: 'Ravi Kumar',
      email: 'ravi@dps.edu',
      persona: 'TM',
      passwordHash,
    });
    await this.ensureAssignment(ravi.id, transportManager.id, 'SCHOOL', [schoolA.id]);

    for (const user of [priya, asha, kabir, meera, ravi]) {
      if (user) await this.abilities.syncDenormalized(user.id);
    }

    logSeed(this.logger, 'Seeded RBAC catalogue, system roles, School A/B, and demo assignments');
    logSeed(this.logger, '  site_admin  meera@dps.edu / Sch00lBus!  School A');
    logSeed(this.logger, '  TM      ravi@dps.edu / Sch00lBus!   School A');
  }

  private async ensureSchool(
    organizationId: string,
    id: string,
    name: string,
    code: string,
    address: string,
  ) {
    const existing = await this.store.findSchoolByIdOrOrgCode(id, organizationId, code);
    if (existing) return existing;
    return this.store.createSchool({
      id,
      organizationId,
      name,
      code,
      address,
    });
  }

  private async ensureDemoUser(
    organizationId: string,
    input: { name: string; email: string; persona: 'site_admin' | 'TM'; passwordHash: string },
  ) {
    const existing = await this.store.findUserByOrgEmail(organizationId, input.email);
    if (existing) return existing;
    return this.store.createDemoUser({
      organizationId,
      name: input.name,
      email: input.email,
      persona: input.persona,
      passwordHash: input.passwordHash,
    });
  }

  private async ensureAssignment(
    userId: string,
    roleId: string,
    scope: 'ORG' | 'SCHOOL',
    schoolIds: string[],
  ) {
    const existing = await this.store.findUserRoleLink(userId, roleId);
    if (existing) {
      if (scope === 'SCHOOL') {
        const have = new Set(existing.schoolIds);
        const missing = schoolIds.filter((id) => !have.has(id));
        if (missing.length) {
          await this.store.addRoleSchools(existing.id, missing);
        }
      }
      return;
    }
    await this.store.createUserRoleLink({ userId, roleId, scope, schoolIds });
  }
}
