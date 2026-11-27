import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, ILike, In, IsNull, Repository } from 'typeorm';
import type { DeviceStatus } from '../../../common/constants/platform.constants.js';
import type { UserScope } from '../../../common/types/authenticated-user.js';
import { DeviceEntity } from '../../../database/entities/device.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { RoleEntity } from '../../../database/entities/role.entity.js';
import { SchoolEntity } from '../../../database/entities/school.entity.js';
import { StaffProfileEntity } from '../../../database/entities/staff-profile.entity.js';
import { SubscriptionEntity } from '../../../database/entities/subscription.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { UserRoleSchoolEntity } from '../../../database/entities/user-role-school.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleDeviceEntity } from '../../../database/entities/vehicle-device.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import { findCurrentSubscription } from '../../billing/utils/current-subscription.util.js';
import { assertDeviceTransition } from '../../platform/utils/device.util.js';
import type {
  FleetDevice,
  FleetDeviceInsert,
  FleetInstallHistoryRow,
  FleetInstallResult,
  FleetListDevicesQuery,
  FleetListStaffQuery,
  FleetListVehiclesQuery,
  FleetOpenInstall,
  FleetStaffProfile,
  FleetStaffProfileInsert,
  FleetStaffProfilePatch,
  FleetStaffUser,
  FleetStaffUserInsert,
  FleetStaffUserPatch,
  FleetStaffVehicleAssignment,
  FleetStore,
  FleetVehicle,
  FleetVehicleAssignmentPublic,
  FleetVehicleInsert,
  FleetVehicleInstall,
  FleetVehiclePatch,
  FleetVehicleStaffReplace,
  FleetVehicleStaffRow,
} from './fleet.store.js';

@Injectable()
export class TypeOrmFleetStore implements FleetStore {
  constructor(
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(VehicleDeviceEntity) private readonly vehicleDevices: Repository<VehicleDeviceEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly vehicleStaff: Repository<VehicleStaffEntity>,
    @InjectRepository(SchoolEntity) private readonly schools: Repository<SchoolEntity>,
    @InjectRepository(SubscriptionEntity) private readonly subscriptions: Repository<SubscriptionEntity>,
    @InjectRepository(StaffProfileEntity) private readonly profiles: Repository<StaffProfileEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(UserRoleSchoolEntity) private readonly userRoleSchools: Repository<UserRoleSchoolEntity>,
    @InjectRepository(DeviceEntity) private readonly devices: Repository<DeviceEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async listVehicles(query: FleetListVehiclesQuery): Promise<{ rows: FleetVehicle[]; total: number }> {
    const where: Record<string, unknown> = { organizationId: query.organizationId };
    if (query.status) where.status = query.status;
    if (query.registrationContains) where.registrationNumber = ILike(`%${query.registrationContains}%`);
    if (query.schoolIds) where.schoolId = In(query.schoolIds);
    if (query.schoolId) where.schoolId = query.schoolId;
    const [rows, total] = await this.vehicles.findAndCount({
      where,
      order: { [query.sortField]: query.sortDirection },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toVehicle(row)), total };
  }

  async findVehicleById(id: string): Promise<FleetVehicle | null> {
    const row = await this.vehicles.findOneBy({ id });
    return row ? this.toVehicle(row) : null;
  }

  hasRegistration(organizationId: string, registrationNumber: string): Promise<boolean> {
    return this.vehicles.existsBy({ organizationId, registrationNumber });
  }

  async insertVehicle(input: FleetVehicleInsert): Promise<FleetVehicle> {
    const saved = await this.vehicles.save(this.vehicles.create({ ...input, routes: 0 }));
    return this.toVehicle(saved);
  }

  async updateVehicle(id: string, patch: FleetVehiclePatch): Promise<FleetVehicle> {
    const row = await this.vehicles.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toVehicle(await this.vehicles.save(row));
  }

  async deleteVehicle(id: string): Promise<void> {
    const row = await this.vehicles.findOneByOrFail({ id });
    await this.vehicles.remove(row);
  }

  async findOpenInstallOnVehicle(vehicleId: string): Promise<FleetOpenInstall | null> {
    const row = await this.vehicleDevices.findOne({
      where: { vehicleId, removedAt: IsNull() },
      relations: ['device'],
    });
    if (!row) return null;
    return {
      id: row.id,
      vehicleId: row.vehicleId,
      deviceId: row.deviceId,
      imei: row.device?.imei ?? null,
      deviceStatus: row.device?.status ?? null,
    };
  }

  countVehiclesInOrg(organizationId: string): Promise<number> {
    return this.vehicles.count({ where: { organizationId } });
  }

  async findVehiclePlanLimit(organizationId: string): Promise<number | null> {
    const sub = await findCurrentSubscription(this.subscriptions, organizationId);
    return sub?.plan?.limits?.vehicles ?? null;
  }

  async findSchoolInOrg(schoolId: string, organizationId: string): Promise<{ id: string } | null> {
    const row = await this.schools.findOneBy({ id: schoolId, organizationId });
    return row ? { id: row.id } : null;
  }

  async syncSchoolVehicleCount(schoolId: string): Promise<void> {
    const vehicles = await this.vehicles.count({ where: { schoolId } });
    await this.schools.update({ id: schoolId }, { vehicles });
  }

  async listActiveInstallsForVehicles(vehicleIds: string[]): Promise<FleetVehicleInstall[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.vehicleDevices.find({
      where: { vehicleId: In(vehicleIds), removedAt: IsNull() },
      relations: ['device'],
    });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      deviceId: row.deviceId,
      imei: row.device?.imei ?? '',
    }));
  }

  async listStaffOnVehicles(vehicleIds: string[]): Promise<FleetVehicleStaffRow[]> {
    if (!vehicleIds.length) return [];
    const rows = await this.vehicleStaff.find({
      where: { vehicleId: In(vehicleIds) },
      relations: ['user'],
    });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      userId: row.userId,
      name: row.user?.name ?? '',
      assignmentRole: row.assignmentRole,
      validFrom: row.validFrom,
      validTo: row.validTo,
    }));
  }

  async listStaff(query: FleetListStaffQuery): Promise<{ rows: FleetStaffProfile[]; total: number }> {
    const qb = this.profiles
      .createQueryBuilder('profile')
      .innerJoinAndSelect('profile.user', 'user')
      .where('user.organization_id = :orgId', { orgId: query.organizationId });
    if (query.selfUserId) {
      qb.andWhere('profile.user_id = :selfId', { selfId: query.selfUserId });
    } else if (query.schoolIds) {
      qb.andWhere('(cardinality(user.site_ids) = 0 OR user.site_ids && :schoolIds)', {
        schoolIds: query.schoolIds,
      });
    }
    if (query.role) qb.andWhere('profile.role = :role', { role: query.role });
    if (query.search) {
      qb.andWhere('(user.name ILIKE :q OR user.phone ILIKE :q)', { q: `%${query.search}%` });
    }
    if (query.sortField === 'name') qb.orderBy('user.name', query.sortDirection);
    else qb.orderBy('user.created_at', query.sortDirection);

    const [rows, total] = await qb.skip(query.skip).take(query.take).getManyAndCount();
    return { rows: rows.map((row) => this.toStaffProfile(row)), total };
  }

  async findStaffProfile(userId: string): Promise<FleetStaffProfile | null> {
    const row = await this.profiles.findOne({ where: { userId }, relations: ['user'] });
    return row ? this.toStaffProfile(row) : null;
  }

  async listAssignmentsForStaff(userId: string): Promise<FleetStaffVehicleAssignment[]> {
    const rows = await this.vehicleStaff.find({ where: { userId }, relations: ['vehicle'] });
    return rows.map((row) => ({
      vehicleId: row.vehicleId,
      registrationNumber: row.vehicle?.registrationNumber,
      assignmentRole: row.assignmentRole,
      validFrom: row.validFrom,
      validTo: row.validTo,
    }));
  }

  async findUserByPhone(organizationId: string, phone: string): Promise<FleetStaffUser | null> {
    const row = await this.users.findOne({ where: { organizationId, phone } });
    return row ? this.toStaffUser(row) : null;
  }

  async insertStaffUser(input: FleetStaffUserInsert): Promise<FleetStaffUser> {
    const saved = await this.users.save(
      this.users.create({
        ...input,
        permissions: [],
        tokenVersion: 0,
      }),
    );
    return this.toStaffUser(saved);
  }

  async insertStaffProfile(input: FleetStaffProfileInsert): Promise<void> {
    await this.profiles.save(this.profiles.create(input));
  }

  async updateStaffUser(id: string, patch: FleetStaffUserPatch): Promise<FleetStaffUser> {
    const row = await this.users.findOneByOrFail({ id });
    Object.assign(row, patch);
    return this.toStaffUser(await this.users.save(row));
  }

  async updateStaffProfile(userId: string, patch: FleetStaffProfilePatch): Promise<void> {
    const row = await this.profiles.findOneByOrFail({ userId });
    Object.assign(row, patch);
    await this.profiles.save(row);
  }

  async listAssignmentsOnVehicle(vehicleId: string): Promise<FleetVehicleAssignmentPublic[]> {
    const rows = await this.vehicleStaff.find({ where: { vehicleId }, relations: ['user'] });
    return rows.map((row) => ({
      staffUserId: row.userId,
      name: row.user?.name,
      role: row.assignmentRole,
      validFrom: row.validFrom,
      validTo: row.validTo,
    }));
  }

  async findStaffProfilesByUserIds(userIds: string[]): Promise<FleetStaffProfile[]> {
    if (!userIds.length) return [];
    const rows = await this.profiles.find({
      where: { userId: In(userIds) },
      relations: ['user'],
    });
    return rows.map((row) => this.toStaffProfile(row));
  }

  async replaceVehicleStaff(vehicleId: string, assignments: FleetVehicleStaffReplace[]): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(VehicleStaffEntity);
      await repo.delete({ vehicleId });
      await repo.save(
        assignments.map((assignment) =>
          repo.create({
            vehicleId,
            userId: assignment.userId,
            assignmentRole: assignment.assignmentRole,
            validFrom: assignment.validFrom,
            validTo: assignment.validTo,
          }),
        ),
      );
    });
  }

  async assignSystemStaffRole(
    userId: string,
    roleName: string,
    scope: UserScope,
    schoolIds: string[],
  ): Promise<void> {
    const system = await this.roles.findOne({ where: { name: roleName, organizationId: IsNull() } });
    if (!system) return;
    const row = await this.userRoles.save(
      this.userRoles.create({
        userId,
        roleId: system.id,
        scope,
        validFrom: null,
        validUntil: null,
        schools: [],
      }),
    );
    if (scope === 'SCHOOL' && schoolIds.length) {
      await this.userRoleSchools.save(
        schoolIds.map((schoolId) => this.userRoleSchools.create({ userRoleId: row.id, schoolId })),
      );
    }
  }

  async listDevices(query: FleetListDevicesQuery): Promise<{ rows: FleetDevice[]; total: number }> {
    const where: Record<string, unknown> = { organizationId: query.organizationId };
    if (query.imeiContains) where.imei = ILike(`%${query.imeiContains}%`);
    const [rows, total] = await this.devices.findAndCount({
      where,
      order: { [query.sortField]: query.sortDirection },
      skip: query.skip,
      take: query.take,
    });
    return { rows: rows.map((row) => this.toDevice(row)), total };
  }

  async findDeviceById(id: string): Promise<FleetDevice | null> {
    const row = await this.devices.findOneBy({ id });
    return row ? this.toDevice(row) : null;
  }

  async findActiveInstallWithVehicle(
    deviceId: string,
  ): Promise<{ vehicleId: string; registrationNumber: string | undefined } | null> {
    const row = await this.vehicleDevices.findOne({
      where: { deviceId, removedAt: IsNull() },
      relations: ['vehicle'],
    });
    if (!row) return null;
    return { vehicleId: row.vehicleId, registrationNumber: row.vehicle?.registrationNumber };
  }

  async installDeviceOnVehicle(vehicleId: string, deviceId: string): Promise<FleetInstallResult> {
    return this.dataSource.transaction(async (manager) => {
      const vehicleDevices = manager.getRepository(VehicleDeviceEntity);
      const devices = manager.getRepository(DeviceEntity);
      const current = await vehicleDevices.findOne({
        where: { vehicleId, removedAt: IsNull() },
        relations: ['device'],
      });
      const evictedImei = current?.device?.imei ?? null;
      const evictedDeviceId = current?.device ? current.deviceId : null;
      if (current) {
        current.removedAt = new Date();
        await vehicleDevices.save(current);
        if (current.device) {
          assertDeviceTransition(current.device.status, 'ALLOCATED');
          current.device.status = 'ALLOCATED';
          await devices.save(current.device);
        }
      }

      const fresh = await devices.findOneByOrFail({ id: deviceId });
      assertDeviceTransition(fresh.status, 'INSTALLED');
      fresh.status = 'INSTALLED';
      await devices.save(fresh);

      const row = await vehicleDevices.save(
        vehicleDevices.create({
          vehicleId,
          deviceId: fresh.id,
          installedAt: new Date(),
          removedAt: null,
        }),
      );
      return { installedAt: row.installedAt, deviceId: fresh.id, imei: fresh.imei, evictedImei, evictedDeviceId };
    });
  }

  async uninstallDeviceFromVehicle(installId: string, deviceId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const vehicleDevices = manager.getRepository(VehicleDeviceEntity);
      const devices = manager.getRepository(DeviceEntity);
      const row = await vehicleDevices.findOneByOrFail({ id: installId });
      row.removedAt = new Date();
      await vehicleDevices.save(row);
      const fresh = await devices.findOneByOrFail({ id: deviceId });
      assertDeviceTransition(fresh.status, 'ALLOCATED');
      fresh.status = 'ALLOCATED';
      await devices.save(fresh);
    });
  }

  async listInstallHistory(vehicleId: string): Promise<FleetInstallHistoryRow[]> {
    const rows = await this.vehicleDevices.find({
      where: { vehicleId },
      relations: ['device'],
      order: { installedAt: 'ASC' },
    });
    return rows.map((row) => ({
      deviceId: row.deviceId,
      imei: row.device?.imei ?? null,
      installedAt: row.installedAt,
      removedAt: row.removedAt,
    }));
  }

  async findOrganizationBySlug(slug: string): Promise<{ id: string } | null> {
    const row = await this.orgs.findOneBy({ slug });
    return row ? { id: row.id } : null;
  }

  async findDeviceByImei(imei: string): Promise<FleetDevice | null> {
    const row = await this.devices.findOneBy({ imei });
    return row ? this.toDevice(row) : null;
  }

  async insertDevice(input: FleetDeviceInsert): Promise<FleetDevice> {
    return this.toDevice(await this.devices.save(this.devices.create(input)));
  }

  async allocateDeviceToOrg(deviceId: string, organizationId: string, status: DeviceStatus): Promise<void> {
    const row = await this.devices.findOneByOrFail({ id: deviceId });
    row.organizationId = organizationId;
    row.status = status;
    await this.devices.save(row);
  }

  async findVehicleByRegistration(
    organizationId: string,
    registrationNumber: string,
  ): Promise<FleetVehicle | null> {
    const row = await this.vehicles.findOneBy({ organizationId, registrationNumber });
    return row ? this.toVehicle(row) : null;
  }

  async findOpenInstallOnDevice(deviceId: string): Promise<{ vehicleId: string } | null> {
    const row = await this.vehicleDevices.findOneBy({ deviceId, removedAt: IsNull() });
    return row ? { vehicleId: row.vehicleId } : null;
  }

  async markDeviceInstalled(deviceId: string): Promise<void> {
    const row = await this.devices.findOneByOrFail({ id: deviceId });
    row.status = 'INSTALLED';
    await this.devices.save(row);
  }

  async insertVehicleInstall(vehicleId: string, deviceId: string): Promise<void> {
    await this.vehicleDevices.save(
      this.vehicleDevices.create({
        vehicleId,
        deviceId,
        installedAt: new Date(),
        removedAt: null,
      }),
    );
  }

  hasVehicleStaffLink(vehicleId: string, userId: string): Promise<boolean> {
    return this.vehicleStaff.existsBy({ vehicleId, userId });
  }

  async insertVehicleStaffLink(input: FleetVehicleStaffReplace & { vehicleId: string }): Promise<void> {
    await this.vehicleStaff.save(
      this.vehicleStaff.create({
        vehicleId: input.vehicleId,
        userId: input.userId,
        assignmentRole: input.assignmentRole,
        validFrom: input.validFrom,
        validTo: input.validTo,
      }),
    );
  }

  async findUserByEmail(organizationId: string, email: string): Promise<FleetStaffUser | null> {
    const row = await this.users.findOneBy({ organizationId, email });
    return row ? this.toStaffUser(row) : null;
  }

  async hasStaffProfile(userId: string): Promise<boolean> {
    return this.profiles.existsBy({ userId });
  }

  async hasUserRole(userId: string, roleName: string): Promise<boolean> {
    const system = await this.roles.findOne({ where: { name: roleName, organizationId: IsNull() } });
    if (!system) return false;
    return this.userRoles.existsBy({ userId, roleId: system.id });
  }

  async assignSystemStaffRoleIfMissing(
    userId: string,
    roleName: string,
    scope: UserScope,
    schoolIds: string[],
  ): Promise<boolean> {
    const system = await this.roles.findOne({ where: { name: roleName, organizationId: IsNull() } });
    if (!system) return false;
    let assignment = await this.userRoles.findOne({ where: { userId, roleId: system.id } });
    if (!assignment) {
      assignment = await this.userRoles.save(
        this.userRoles.create({
          userId,
          roleId: system.id,
          scope,
          validFrom: null,
          validUntil: null,
          schools: [],
        }),
      );
      if (schoolIds.length) {
        await this.userRoleSchools.save(
          schoolIds.map((schoolId) =>
            this.userRoleSchools.create({ userRoleId: assignment!.id, schoolId }),
          ),
        );
      }
    }
    return true;
  }

  private toVehicle(row: VehicleEntity): FleetVehicle {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      registrationNumber: row.registrationNumber,
      type: row.type,
      make: row.make,
      model: row.model,
      year: row.year,
      seatingCapacity: row.seatingCapacity,
      colour: row.colour,
      fuel: row.fuel,
      overspeedLimitKmh: row.overspeedLimitKmh,
      status: row.status,
      routes: row.routes ?? 0,
      createdAt: row.createdAt,
    };
  }

  private toStaffUser(row: UserEntity): FleetStaffUser {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      email: row.email,
      phone: row.phone,
      status: row.status,
    };
  }

  private toStaffProfile(row: StaffProfileEntity): FleetStaffProfile {
    return {
      userId: row.userId,
      role: row.role,
      licenceNumber: row.licenceNumber,
      licenceExpiry: row.licenceExpiry,
      joiningDate: row.joiningDate,
      emergencyContactName: row.emergencyContactName,
      emergencyContactPhone: row.emergencyContactPhone,
      user: this.toStaffUser(row.user),
    };
  }

  private toDevice(row: DeviceEntity): FleetDevice {
    return {
      id: row.id,
      imei: row.imei,
      simNumber: row.simNumber,
      protocol: row.protocol,
      model: row.model,
      status: row.status,
      organizationId: row.organizationId,
    };
  }
}
