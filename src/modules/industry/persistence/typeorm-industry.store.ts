import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import type { Industry, IndustryModule } from '../../../common/constants/industry.constants.js';
import type { TenantPersona } from '../../../common/constants/user.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';
import { DeviceEntity } from '../../../database/entities/device.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { PlanEntity } from '../../../database/entities/plan.entity.js';
import { RoleEntity } from '../../../database/entities/role.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentEntity } from '../../../database/entities/student.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { UserRoleSchoolEntity } from '../../../database/entities/user-role-school.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import type {
  IndustryOrg,
  IndustryPassenger,
  IndustrySite,
  IndustryStore,
  IndustryUser,
} from './industry.store.js';

@Injectable()
export class TypeOrmIndustryStore implements IndustryStore {
  constructor(
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(UserRoleSchoolEntity) private readonly userRoleSchools: Repository<UserRoleSchoolEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(DeviceEntity) private readonly devices: Repository<DeviceEntity>,
    @InjectRepository(StudentEntity) private readonly students: Repository<StudentEntity>,
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
  ) {}

  async ensureOrg(input: {
    slug: string;
    name: string;
    industry: Industry;
    contactEmail: string;
    planName: string;
    enabledModules: IndustryModule[];
  }): Promise<IndustryOrg> {
    let org = await this.orgs.findOneBy({ slug: input.slug });
    if (!org) {
      org = await this.orgs.save(
        this.orgs.create({
          slug: input.slug,
          name: input.name,
          industry: input.industry,
          enabledModules: input.enabledModules,
          status: 'ACTIVE',
          contactEmail: input.contactEmail,
          contactPhone: null,
          statusReason: null,
          logoUrl: null,
        }),
      );
    } else {
      org.industry = input.industry;
      org.enabledModules = input.enabledModules;
      org = await this.orgs.save(org);
    }

    const plan = await this.plans.findOneBy({ name: input.planName });
    if (plan && (await this.subscriptions.count({ where: { organizationId: org.id } })) === 0) {
      const today = new Date().toISOString().slice(0, 10);
      await this.subscriptions.save(
        this.subscriptions.create({
          organizationId: org.id,
          planId: plan.id,
          cycle: 'MONTHLY',
          kind: 'PAID',
          status: 'ACTIVE',
          startDate: today,
          endDate: null,
        }),
      );
    }
    return { id: org.id };
  }

  async ensureSite(input: {
    organizationId: string;
    id: string;
    name: string;
    code: string;
    address: string;
  }): Promise<IndustrySite> {
    const existing = await this.schools.findOne({
      where: [{ id: input.id }, { organizationId: input.organizationId, code: input.code }],
    });
    if (existing) return { id: existing.id };
    const row = await this.schools.save(
      this.schools.create({
        id: input.id,
        organizationId: input.organizationId,
        name: input.name,
        code: input.code,
        status: 'ACTIVE',
        board: null,
        address: input.address,
        latitude: 28.495,
        longitude: 77.089,
        timezone: 'Asia/Kolkata',
      }),
    );
    return { id: row.id };
  }

  async ensureUser(input: {
    organizationId: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    persona: TenantPersona;
    scope: UserScope;
    passwordHash: string | null;
    permissions?: string[];
  }): Promise<IndustryUser> {
    const existing = input.email
      ? await this.users.findOneBy({ organizationId: input.organizationId, email: input.email })
      : await this.users.findOneBy({ organizationId: input.organizationId, phone: input.phone ?? '' });
    if (existing) return { id: existing.id };
    const row = await this.users.save(
      this.users.create({
        organizationId: input.organizationId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
        persona: input.persona,
        scope: input.scope,
        schoolIds: [],
        permissions: input.permissions ?? [],
        tokenVersion: 0,
      }),
    );
    return { id: row.id };
  }

  async assignSystemRole(input: {
    userId: string;
    roleName: string;
    scope: 'ORG' | 'SCHOOL';
    schoolIds: string[];
  }): Promise<void> {
    const role = await this.roles.findOne({ where: { name: input.roleName, organizationId: IsNull() } });
    if (!role) return;
    let assignment = await this.userRoles.findOne({
      where: { userId: input.userId, roleId: role.id },
      relations: ['schools'],
    });
    if (!assignment) {
      assignment = await this.userRoles.save(
        this.userRoles.create({
          userId: input.userId,
          roleId: role.id,
          scope: input.scope,
          validFrom: null,
          validUntil: null,
          schools: [],
        }),
      );
    }
    if (input.scope === 'SCHOOL' && input.schoolIds.length) {
      const have = new Set((assignment.schools ?? []).map((row) => row.schoolId));
      const missing = input.schoolIds.filter((id) => !have.has(id));
      if (missing.length) {
        await this.userRoleSchools.save(
          missing.map((schoolId) => this.userRoleSchools.create({ userRoleId: assignment.id, schoolId })),
        );
      }
    }
  }

  async ensureVehicle(input: {
    organizationId: string;
    schoolId: string;
    registrationNumber: string;
    type: string;
    seatingCapacity: number;
  }): Promise<void> {
    const existing = await this.vehicles.findOneBy({
      organizationId: input.organizationId,
      registrationNumber: input.registrationNumber,
    });
    if (existing) return;
    await this.vehicles.save(
      this.vehicles.create({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        registrationNumber: input.registrationNumber,
        type: input.type,
        make: input.type === 'TRUCK' ? 'Tata' : 'Toyota',
        model: input.type === 'TRUCK' ? 'LPT' : 'Innova',
        year: 2025,
        seatingCapacity: input.seatingCapacity,
        colour: input.type === 'TRUCK' ? 'White' : 'Silver',
        fuel: 'DIESEL',
        overspeedLimitKmh: 60,
        status: 'ACTIVE',
        routes: 0,
      }),
    );
  }

  async ensureAllocatedDevice(organizationId: string, imei: string): Promise<void> {
    let device = await this.devices.findOneBy({ imei });
    if (!device) {
      await this.devices.save(
        this.devices.create({
          imei,
          simNumber: null,
          protocol: 'GT06N',
          model: 'GT06N',
          status: 'ALLOCATED',
          organizationId,
        }),
      );
      return;
    }
    if (!device.organizationId) {
      device.organizationId = organizationId;
      device.status = 'ALLOCATED';
      await this.devices.save(device);
    }
  }

  async ensurePassenger(input: {
    organizationId: string;
    schoolId: string;
    admissionNo: string;
    firstName: string;
    lastName: string;
  }): Promise<IndustryPassenger> {
    const existing = await this.students.findOneBy({ schoolId: input.schoolId, admissionNo: input.admissionNo });
    if (existing) return { id: existing.id };
    const row = await this.students.save(
      this.students.create({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        admissionNo: input.admissionNo,
        firstName: input.firstName,
        lastName: input.lastName,
        className: '',
        section: null,
        status: 'ACTIVE',
      }),
    );
    return { id: row.id };
  }

  async ensureGuardianLink(studentId: string, userId: string): Promise<void> {
    const link = await this.guardians.findOneBy({ studentId, userId });
    if (link) return;
    await this.guardians.save(
      this.guardians.create({
        studentId,
        userId,
        relation: 'OTHER',
        isPrimary: true,
        receivesAlerts: true,
      }),
    );
  }
}
