import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, ILike, IsNull, LessThanOrEqual, Repository, type FindOptionsWhere } from 'typeorm';
import type { DeviceProtocol, DeviceStatus, OrgStatus, PlatformUserRole } from '../../../common/constants/platform.constants.js';
import type { UserStatus } from '../../../common/constants/user.constants.js';
import { DeviceEntity } from '../../../database/entities/device.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { PlanEntity } from '../../../database/entities/plan.entity.js';
import { PlatformUserEntity } from '../../../database/entities/platform-user.entity.js';
import { RoleEntity } from '../../../database/entities/role.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { findCurrentSubscription } from '../../billing/utils/current-subscription.util.js';
import type {
  CreateOrgWithTrialInput,
  PlatformDevice,
  PlatformOrg,
  PlatformPlan,
  PlatformSortPage,
  PlatformStore,
  PlatformSubscription,
  PlatformUser,
} from './platform.store.js';

@Injectable()
export class TypeOrmPlatformStore implements PlatformStore {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(PlanEntity) private readonly plans: Repository<PlanEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(DeviceEntity) private readonly devices: Repository<DeviceEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(PlatformUserEntity) private readonly platformUsers: Repository<PlatformUserEntity>,
  ) {}

  async listOrganizations(
    query: PlatformSortPage & { status?: OrgStatus; q?: string },
  ): Promise<{ rows: PlatformOrg[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (query.status) where.status = query.status;
    if (query.q) where.name = ILike(`%${query.q}%`);
    const [rows, total] = await this.orgs.findAndCount({
      where,
      order: { [query.field]: query.direction },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toOrg(row)), total };
  }

  async findOrgById(id: string): Promise<PlatformOrg | null> {
    const row = await this.orgs.findOneBy({ id });
    return row ? this.toOrg(row) : null;
  }

  orgSlugTaken(slug: string): Promise<boolean> {
    return this.orgs.existsBy({ slug });
  }

  async createOrgWithTrial(input: CreateOrgWithTrialInput) {
    return this.dataSource.transaction(async (em) => {
      const organization = await em.save(
        em.create(OrganizationEntity, {
          name: input.name,
          slug: input.slug,
          industry: input.industry,
          enabledModules: input.enabledModules,
          status: 'TRIAL',
          contactEmail: input.contactEmail,
          contactPhone: input.contactPhone,
          logoUrl: null,
          statusReason: null,
        }),
      );
      const subscription = await em.save(
        em.create(SubscriptionEntity, {
          organizationId: organization.id,
          planId: input.planId,
          cycle: 'MONTHLY',
          kind: 'TRIAL',
          status: 'TRIAL',
          startDate: input.trialStart,
          endDate: input.trialEnd,
        }),
      );
      const admin = await em.save(
        em.create(UserEntity, {
          organizationId: organization.id,
          name: input.adminName,
          email: input.adminEmail,
          phone: input.adminPhone,
          passwordHash: null,
          status: 'INVITED',
          persona: 'OA',
          scope: 'ORG',
          schoolIds: [],
          permissions: input.adminPermissions,
          tokenVersion: 0,
          inviteTokenHash: input.inviteTokenHash,
          inviteExpiresAt: input.inviteExpiresAt,
        }),
      );
      return {
        organization: this.toOrg(organization),
        subscription: { id: subscription.id, cycle: subscription.cycle, startDate: subscription.startDate },
        admin: { id: admin.id },
      };
    });
  }

  async assignGlobalOrgAdminRole(userId: string): Promise<void> {
    const orgAdmin = await this.roles.findOne({ where: { name: 'Org Admin', organizationId: IsNull() } });
    if (!orgAdmin) return;
    await this.userRoles.save(
      this.userRoles.create({
        userId,
        roleId: orgAdmin.id,
        scope: 'ORG',
        validFrom: null,
        validUntil: null,
        schools: [],
      }),
    );
  }

  async updateOrg(
    id: string,
    patch: { name?: string; contactEmail?: string; contactPhone?: string | null },
  ): Promise<PlatformOrg> {
    const org = await this.orgs.findOneByOrFail({ id });
    if (patch.name !== undefined) org.name = patch.name;
    if (patch.contactEmail !== undefined) org.contactEmail = patch.contactEmail;
    if (patch.contactPhone !== undefined) org.contactPhone = patch.contactPhone;
    return this.toOrg(await this.orgs.save(org));
  }

  async saveOrgStatus(id: string, status: OrgStatus, statusReason: string | null): Promise<void> {
    const org = await this.orgs.findOneByOrFail({ id });
    org.status = status;
    org.statusReason = statusReason;
    await this.orgs.save(org);
  }

  async bumpOrgUserTokens(organizationId: string): Promise<void> {
    await this.users.increment({ organizationId }, 'tokenVersion', 1);
  }

  async purgeOrg(id: string): Promise<void> {
    await this.devices.update({ organizationId: id }, { organizationId: null, status: 'IN_STOCK' });
    await this.orgs.delete({ id });
  }

  async findCancelledOrgsDueForPurge(cutoff: Date | null): Promise<{ id: string }[]> {
    const where: FindOptionsWhere<OrganizationEntity> = { status: 'CANCELLED' };
    if (cutoff) where.updatedAt = LessThanOrEqual(cutoff);
    const rows = await this.orgs.find({ where });
    return rows.map((row) => ({ id: row.id }));
  }

  countOrgDevices(organizationId: string): Promise<number> {
    return this.devices.count({ where: { organizationId } });
  }

  async findCurrentSubscription(organizationId: string): Promise<PlatformSubscription | null> {
    const row = await findCurrentSubscription(this.subscriptions, organizationId);
    if (!row) return null;
    return {
      id: row.id,
      planId: row.planId,
      planName: row.plan?.name ?? null,
      cycle: row.cycle,
      kind: row.kind,
      status: row.status,
      startDate: row.startDate,
      endDate: row.endDate,
      graceEndsAt: row.graceEndsAt,
    };
  }

  async listPlans(query: PlatformSortPage & { q?: string }): Promise<{ rows: PlatformPlan[]; total: number }> {
    const where = query.q ? { name: ILike(`%${query.q}%`) } : {};
    const [rows, total] = await this.plans.findAndCount({
      where,
      order: { [query.field]: query.direction },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toPlan(row)), total };
  }

  async findPlanById(id: string): Promise<PlatformPlan | null> {
    const row = await this.plans.findOneBy({ id });
    return row ? this.toPlan(row) : null;
  }

  async createPlan(input: {
    name: string;
    limits: PlatformPlan['limits'];
    featureKeys: string[];
    isActive: boolean;
  }): Promise<PlatformPlan> {
    const row = await this.plans.save(
      this.plans.create({
        name: input.name,
        limits: input.limits,
        featureKeys: input.featureKeys,
        isActive: input.isActive,
      }),
    );
    return this.toPlan(row);
  }

  async updatePlan(
    id: string,
    patch: {
      name?: string;
      limits?: PlatformPlan['limits'];
      featureKeys?: string[];
      isActive?: boolean;
    },
  ): Promise<PlatformPlan> {
    const plan = await this.plans.findOneByOrFail({ id });
    if (patch.name !== undefined) plan.name = patch.name;
    if (patch.limits !== undefined) plan.limits = patch.limits;
    if (patch.featureKeys !== undefined) plan.featureKeys = patch.featureKeys;
    if (patch.isActive !== undefined) plan.isActive = patch.isActive;
    return this.toPlan(await this.plans.save(plan));
  }

  async findOrgIdsOnPlan(planId: string): Promise<string[]> {
    const rows = await this.subscriptions.find({ where: { planId }, select: { organizationId: true } });
    return rows.map((row) => row.organizationId);
  }

  countUsersInOrgs(organizationIds: string[]): Promise<number> {
    if (!organizationIds.length) return Promise.resolve(0);
    return this.users.count({ where: organizationIds.map((organizationId) => ({ organizationId })) });
  }

  countDevicesInOrgs(organizationIds: string[]): Promise<number> {
    if (!organizationIds.length) return Promise.resolve(0);
    return this.devices.count({ where: organizationIds.map((organizationId) => ({ organizationId })) });
  }

  async listDevices(
    query: PlatformSortPage & {
      status?: DeviceStatus;
      protocol?: DeviceProtocol;
      organizationId?: string;
      q?: string;
    },
  ): Promise<{ rows: PlatformDevice[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (query.status) where.status = query.status;
    if (query.protocol) where.protocol = query.protocol;
    if (query.organizationId) where.organizationId = query.organizationId;
    if (query.q) where.imei = ILike(`%${query.q}%`);
    const [rows, total] = await this.devices.findAndCount({
      where,
      order: { [query.field]: query.direction },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toDevice(row)), total };
  }

  imeiExists(imei: string): Promise<boolean> {
    return this.devices.existsBy({ imei });
  }

  async createInStockDevice(input: {
    imei: string;
    simNumber: string | null;
    protocol: DeviceProtocol;
    model: string;
  }): Promise<PlatformDevice> {
    const row = await this.devices.save(
      this.devices.create({
        imei: input.imei,
        simNumber: input.simNumber,
        protocol: input.protocol,
        model: input.model,
        status: 'IN_STOCK',
        organizationId: null,
      }),
    );
    return this.toDevice(row);
  }

  async findDeviceByImei(imei: string): Promise<PlatformDevice | null> {
    const row = await this.devices.findOneBy({ imei });
    return row ? this.toDevice(row) : null;
  }

  async findDeviceById(id: string): Promise<PlatformDevice | null> {
    const row = await this.devices.findOneBy({ id });
    return row ? this.toDevice(row) : null;
  }

  async allocateDevice(deviceId: string, organizationId: string): Promise<void> {
    const device = await this.devices.findOneByOrFail({ id: deviceId });
    device.status = 'ALLOCATED';
    device.organizationId = organizationId;
    await this.devices.save(device);
  }

  async returnDeviceToStock(deviceId: string): Promise<PlatformDevice> {
    const device = await this.devices.findOneByOrFail({ id: deviceId });
    device.status = 'IN_STOCK';
    device.organizationId = null;
    return this.toDevice(await this.devices.save(device));
  }

  async listPlatformUsers(
    query: PlatformSortPage & { role?: PlatformUserRole; status?: UserStatus; q?: string },
  ): Promise<{ rows: PlatformUser[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (query.role) where.role = query.role;
    if (query.status) where.status = query.status;
    if (query.q) where.name = ILike(`%${query.q}%`);
    const [rows, total] = await this.platformUsers.findAndCount({
      where,
      order: { [query.field]: query.direction },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toPlatformUser(row)), total };
  }

  platformEmailTaken(email: string): Promise<boolean> {
    return this.platformUsers.existsBy({ email });
  }

  async createPlatformUser(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: PlatformUserRole;
    permissions: string[];
  }): Promise<PlatformUser> {
    const row = await this.platformUsers.save(
      this.platformUsers.create({
        name: input.name,
        email: input.email,
        passwordHash: input.passwordHash,
        status: 'ACTIVE',
        role: input.role,
        permissions: input.permissions,
        tokenVersion: 0,
      }),
    );
    return this.toPlatformUser(row);
  }

  async findPlatformUserById(id: string): Promise<PlatformUser | null> {
    const row = await this.platformUsers.findOneBy({ id });
    return row ? this.toPlatformUser(row) : null;
  }

  async updatePlatformUser(
    id: string,
    patch: {
      name?: string;
      email?: string;
      role?: PlatformUserRole;
      permissions?: string[];
      status?: UserStatus;
      tokenVersion?: number;
    },
  ): Promise<PlatformUser> {
    const user = await this.platformUsers.findOneByOrFail({ id });
    if (patch.name !== undefined) user.name = patch.name;
    if (patch.email !== undefined) user.email = patch.email;
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.permissions !== undefined) user.permissions = patch.permissions;
    if (patch.status !== undefined) user.status = patch.status;
    if (patch.tokenVersion !== undefined) user.tokenVersion = patch.tokenVersion;
    return this.toPlatformUser(await this.platformUsers.save(user));
  }

  async tenantStatusCounts(): Promise<Record<OrgStatus, number>> {
    const [TRIAL, ACTIVE, SUSPENDED, CANCELLED] = await Promise.all([
      this.orgs.count({ where: { status: 'TRIAL' } }),
      this.orgs.count({ where: { status: 'ACTIVE' } }),
      this.orgs.count({ where: { status: 'SUSPENDED' } }),
      this.orgs.count({ where: { status: 'CANCELLED' } }),
    ]);
    return { TRIAL, ACTIVE, SUSPENDED, CANCELLED };
  }

  async deviceStatusCounts(): Promise<Record<DeviceStatus, number>> {
    const [IN_STOCK, ALLOCATED, INSTALLED, FAULTY, RETIRED] = await Promise.all([
      this.devices.count({ where: { status: 'IN_STOCK' } }),
      this.devices.count({ where: { status: 'ALLOCATED' } }),
      this.devices.count({ where: { status: 'INSTALLED' } }),
      this.devices.count({ where: { status: 'FAULTY' } }),
      this.devices.count({ where: { status: 'RETIRED' } }),
    ]);
    return { IN_STOCK, ALLOCATED, INSTALLED, FAULTY, RETIRED };
  }

  private toOrg(row: OrganizationEntity): PlatformOrg {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      industry: row.industry ?? 'SCHOOL',
      enabledModules: row.enabledModules ?? [],
      status: row.status,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      statusReason: row.statusReason,
      createdAt: row.createdAt,
    };
  }

  private toPlan(row: PlanEntity): PlatformPlan {
    return {
      id: row.id,
      name: row.name,
      industry: row.industry ?? null,
      limits: row.limits,
      featureKeys: row.featureKeys,
      isActive: row.isActive,
      createdAt: row.createdAt,
    };
  }

  private toDevice(row: DeviceEntity): PlatformDevice {
    return {
      id: row.id,
      imei: row.imei,
      simNumber: row.simNumber,
      protocol: row.protocol,
      model: row.model,
      status: row.status,
      organizationId: row.organizationId,
      createdAt: row.createdAt,
    };
  }

  private toPlatformUser(row: PlatformUserEntity): PlatformUser {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      status: row.status,
      permissions: row.permissions,
      tokenVersion: row.tokenVersion,
      createdAt: row.createdAt,
    };
  }
}
