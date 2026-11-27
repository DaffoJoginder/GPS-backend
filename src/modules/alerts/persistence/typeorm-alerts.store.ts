import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import type { AlertType } from '../../../common/constants/alert.constants.js';
import { AlertEntity } from '../../../database/entities/alert.entity.js';
import { AlertRuleEntity } from '../../../database/entities/alert-rule.entity.js';
import { OrganizationEntity } from '../../../database/entities/organization.entity.js';
import { RoleEntity } from '../../../database/entities/role.entity.js';
import { StudentGuardianEntity } from '../../../database/entities/student-guardian.entity.js';
import { StudentTransportEntity } from '../../../database/entities/student-transport.entity.js';
import { TripEntity } from '../../../database/entities/trip.entity.js';
import { UserRoleEntity } from '../../../database/entities/user-role.entity.js';
import { UserEntity } from '../../../database/entities/user.entity.js';
import { VehicleLiveStatusEntity } from '../../../database/entities/vehicle-live-status.entity.js';
import { VehicleStaffEntity } from '../../../database/entities/vehicle-staff.entity.js';
import { VehicleEntity } from '../../../database/entities/vehicle.entity.js';
import { canNotifyParents } from '../utils/notify-parent.util.js';
import type {
  AlertsCreateInput,
  AlertsListFilter,
  AlertsRecord,
  AlertsRule,
  AlertsSeedRuleInput,
  AlertsStore,
} from './alerts.store.js';

@Injectable()
export class TypeOrmAlertsStore implements AlertsStore {
  constructor(
    @InjectRepository(AlertEntity) private readonly alerts: Repository<AlertEntity>,
    @InjectRepository(AlertRuleEntity) private readonly rules: Repository<AlertRuleEntity>,
    @InjectRepository(VehicleEntity) private readonly vehicles: Repository<VehicleEntity>,
    @InjectRepository(UserRoleEntity) private readonly userRoles: Repository<UserRoleEntity>,
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    @InjectRepository(VehicleStaffEntity) private readonly staff: Repository<VehicleStaffEntity>,
    @InjectRepository(VehicleLiveStatusEntity) private readonly liveStatus: Repository<VehicleLiveStatusEntity>,
    @InjectRepository(StudentGuardianEntity) private readonly guardians: Repository<StudentGuardianEntity>,
    @InjectRepository(StudentTransportEntity) private readonly transports: Repository<StudentTransportEntity>,
    @InjectRepository(TripEntity) private readonly trips: Repository<TripEntity>,
    @InjectRepository(OrganizationEntity) private readonly orgs: Repository<OrganizationEntity>,
    @InjectRepository(RoleEntity) private readonly roles: Repository<RoleEntity>,
  ) {}

  async listAlerts(filter: AlertsListFilter): Promise<{ rows: AlertsRecord[]; total: number }> {
    const qb = this.alerts
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.vehicle', 'vehicle')
      .leftJoinAndSelect('a.acknowledger', 'acknowledger')
      .where('a.organization_id = :orgId', { orgId: filter.orgId });

    if (filter.schoolIds) {
      qb.andWhere('(a.site_id IS NULL OR a.site_id IN (:...schools))', { schools: filter.schoolIds });
    }
    if (filter.type) qb.andWhere('a.type = :type', { type: filter.type });
    if (filter.severity) qb.andWhere('a.severity = :severity', { severity: filter.severity });
    if (filter.status) qb.andWhere('a.status = :status', { status: filter.status });
    if (filter.vehicleId) qb.andWhere('a.vehicle_id = :vehicleId', { vehicleId: filter.vehicleId });
    if (filter.dateFrom && filter.dateTo) {
      qb.andWhere('a.createdAt >= :from AND a.createdAt < :to', {
        from: filter.dateFrom,
        to: filter.dateTo,
      });
    }
    if (filter.allowedIds) qb.andWhere('a.id IN (:...allowed)', { allowed: filter.allowedIds });

    const total = await qb.getCount();
    const rows = await qb
      .orderBy(`a.${filter.field}`, filter.direction)
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit)
      .getMany();
    return { rows: rows.map((row) => this.toAlert(row)), total };
  }

  async findAlertInOrg(id: string, orgId: string): Promise<AlertsRecord | null> {
    const row = await this.alerts.findOne({
      where: { id, organizationId: orgId },
      relations: ['vehicle', 'acknowledger'],
    });
    return row ? this.toAlert(row) : null;
  }

  async findAlertById(id: string): Promise<AlertsRecord | null> {
    const row = await this.alerts.findOne({
      where: { id },
      relations: ['vehicle', 'acknowledger'],
    });
    return row ? this.toAlert(row) : null;
  }

  async acknowledgeAlert(
    id: string,
    input: { acknowledgedAt: Date; acknowledgedBy: string; ackNote: string | null },
  ): Promise<void> {
    await this.alerts.update(id, {
      status: 'ACKNOWLEDGED',
      acknowledgedAt: input.acknowledgedAt,
      acknowledgedBy: input.acknowledgedBy,
      ackNote: input.ackNote,
    });
  }

  async resolveAlert(
    id: string,
    input: {
      acknowledgedAt: Date;
      acknowledgedBy: string;
      resolvedAt: Date;
      resolvedBy: string;
    },
  ): Promise<void> {
    await this.alerts.update(id, {
      status: 'RESOLVED',
      acknowledgedAt: input.acknowledgedAt,
      acknowledgedBy: input.acknowledgedBy,
      resolvedAt: input.resolvedAt,
      resolvedBy: input.resolvedBy,
    });
  }

  async findVehicleInOrg(vehicleId: string, orgId: string): Promise<{ id: string; schoolId: string | null } | null> {
    const row = await this.vehicles.findOneBy({ id: vehicleId, organizationId: orgId });
    return row ? { id: row.id, schoolId: row.schoolId } : null;
  }

  isStaffAssigned(vehicleId: string, userId: string): Promise<boolean> {
    return this.staff.existsBy({ vehicleId, userId });
  }

  async findTripInOrg(
    tripId: string,
    orgId: string,
  ): Promise<{ id: string; driverId: string | null; attendantId: string | null } | null> {
    const row = await this.trips.findOneBy({ id: tripId, organizationId: orgId });
    return row ? { id: row.id, driverId: row.driverId, attendantId: row.attendantId } : null;
  }

  async findTripById(tripId: string): Promise<{ id: string; routeId: string } | null> {
    const row = await this.trips.findOneBy({ id: tripId });
    return row ? { id: row.id, routeId: row.routeId } : null;
  }

  async findLiveLocation(vehicleId: string): Promise<{ lat: number | null; lng: number | null } | null> {
    const row = await this.liveStatus.findOneBy({ vehicleId });
    return row ? { lat: row.lat, lng: row.lng } : null;
  }

  async findEnabledRules(organizationId: string, type: AlertType): Promise<AlertsRule[]> {
    const rows = await this.rules.find({
      where: { organizationId, type, enabled: true },
    });
    return rows.map((row) => this.toRule(row));
  }

  async findLatestAlertByVehicleType(vehicleId: string, type: AlertType): Promise<AlertsRecord | null> {
    const row = await this.alerts.findOne({
      where: { vehicleId, type },
      order: { createdAt: 'DESC' },
    });
    return row ? this.toAlert(row) : null;
  }

  async bumpAlertCount(id: string, data: Record<string, unknown>): Promise<AlertsRecord | null> {
    const row = await this.alerts.findOneBy({ id });
    if (!row) return null;
    row.data = data;
    await this.alerts.save(row);
    return this.toAlert(row);
  }

  async createAlert(input: AlertsCreateInput): Promise<AlertsRecord> {
    const saved = await this.alerts.save(
      this.alerts.create({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        vehicleId: input.vehicleId,
        tripId: input.tripId,
        type: input.type,
        severity: input.severity,
        status: 'OPEN',
        lat: input.lat,
        lng: input.lng,
        data: input.data,
      }),
    );
    const loaded = await this.alerts.findOne({
      where: { id: saved.id },
      relations: ['vehicle', 'acknowledger'],
    });
    return this.toAlert(loaded ?? saved);
  }

  async findUserIdsWithRolesInOrg(roleIds: string[], organizationId: string): Promise<string[]> {
    if (!roleIds.length) return [];
    const assignments = await this.userRoles.find({
      where: { roleId: In(roleIds) },
      relations: ['user'],
    });
    const ids = new Set<string>();
    for (const row of assignments) {
      if (row.user?.organizationId === organizationId) ids.add(row.userId);
    }
    return [...ids];
  }

  async findActiveUserIdsInOrg(organizationId: string): Promise<string[]> {
    const staff = await this.users.find({ where: { organizationId, status: 'ACTIVE' } });
    return staff.map((user) => user.id);
  }

  async findGuardianUserIdsOnRoute(routeId: string): Promise<string[]> {
    const transports = await this.transports.find({
      where: [{ pickupRouteId: routeId }, { dropRouteId: routeId }],
    });
    const studentIds = transports.map((row) => row.studentId);
    if (!studentIds.length) return [];
    const links = await this.guardians.find({ where: { studentId: In(studentIds) } });
    return [...new Set(links.map((link) => link.userId))];
  }

  async findParentVisibleAlertIds(userId: string): Promise<string[]> {
    const links = await this.guardians.find({ where: { userId } });
    if (!links.length) return [];
    const transports = await this.transports.find({
      where: { studentId: In(links.map((link) => link.studentId)) },
    });
    const routeIds = [...new Set(transports.flatMap((row) => [row.pickupRouteId, row.dropRouteId]))];
    if (!routeIds.length) return [];
    const trips = await this.trips.find({ where: { routeId: In(routeIds), status: 'IN_PROGRESS' } });
    const tripIds = trips.map((row) => row.id);
    if (!tripIds.length) return [];
    const rows = await this.alerts.find({ where: { tripId: In(tripIds) } });
    return rows.filter((row) => canNotifyParents(row.type, true)).map((row) => row.id);
  }

  async listRulesForOrg(organizationId: string): Promise<AlertsRule[]> {
    const rows = await this.rules.find({
      where: { organizationId },
      order: { type: 'ASC' },
    });
    return rows.map((row) => this.toRule(row));
  }

  async findSystemRoleIdsByNames(names: string[]): Promise<string[]> {
    const rows = await this.roles.find({
      where: { name: In(names), organizationId: IsNull() },
    });
    return rows.map((row) => row.id);
  }

  async findAllOrganizationIds(): Promise<string[]> {
    const rows = await this.orgs.find();
    return rows.map((row) => row.id);
  }

  async findOrgWideRule(
    organizationId: string,
    type: AlertType,
  ): Promise<{ id: string; channels: string[] } | null> {
    const row = await this.rules.findOne({
      where: { organizationId, type, schoolId: IsNull() },
    });
    return row ? { id: row.id, channels: row.channels } : null;
  }

  async updateRuleChannels(id: string, channels: string[]): Promise<void> {
    await this.rules.update(id, { channels });
  }

  async insertOrgWideRule(input: AlertsSeedRuleInput): Promise<void> {
    await this.rules.save(
      this.rules.create({
        organizationId: input.organizationId,
        schoolId: null,
        type: input.type,
        thresholdValue: input.thresholdValue,
        thresholdDurationSeconds: input.thresholdDurationSeconds,
        cooldownSeconds: input.cooldownSeconds,
        severity: input.severity,
        recipientRoleIds: input.recipientRoleIds,
        channels: input.channels,
        notifyParents: input.notifyParents,
        enabled: true,
      }),
    );
  }

  private toAlert(row: AlertEntity): AlertsRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      vehicleId: row.vehicleId,
      registrationNumber: row.vehicle?.registrationNumber ?? null,
      tripId: row.tripId,
      type: row.type,
      severity: row.severity,
      status: row.status,
      lat: row.lat,
      lng: row.lng,
      data: row.data,
      createdAt: row.createdAt,
      acknowledgedAt: row.acknowledgedAt,
      acknowledgedBy: row.acknowledgedBy,
      acknowledgerName: row.acknowledger?.name ?? null,
      ackNote: row.ackNote,
      resolvedAt: row.resolvedAt,
      resolvedBy: row.resolvedBy,
    };
  }

  private toRule(row: AlertRuleEntity): AlertsRule {
    return {
      id: row.id,
      type: row.type,
      schoolId: row.schoolId,
      thresholdValue: row.thresholdValue,
      thresholdDurationSeconds: row.thresholdDurationSeconds,
      cooldownSeconds: row.cooldownSeconds,
      severity: row.severity,
      recipientRoleIds: row.recipientRoleIds,
      channels: row.channels,
      notifyParents: row.notifyParents,
      enabled: row.enabled,
    };
  }
}
