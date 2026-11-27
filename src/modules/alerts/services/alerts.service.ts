import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import {
  DEFAULT_COOLDOWN_SECONDS,
  DEFAULT_SEVERITY,
  type AlertType,
} from '../../../common/constants/alert.constants.js';
import { AlertErrorCodes, CommonErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { DEFAULT_CHANNELS } from '../../../common/constants/notification.constants.js';
import { NotificationDispatcherService } from '../../notifications/services/notification-dispatcher.service.js';
import { canNotifyParents } from '../utils/notify-parent.util.js';
import { isWithinCooldown } from '../utils/cooldown.util.js';
import { resolveRule } from '../utils/rule-resolution.util.js';
import { resolveSeverity } from '../utils/severity.util.js';
import type { AcknowledgeAlertDto } from '../dto/acknowledge-alert.dto.js';
import type { ListAlertsDto } from '../dto/list-alerts.dto.js';
import type { RaiseSosDto } from '../dto/raise-sos.dto.js';
import {
  ALERTS_STORE,
  type AlertsRecord,
  type AlertsRule,
  type AlertsStore,
} from '../persistence/alerts.store.js';

export interface RaiseAlertInput {
  organizationId: string;
  schoolId: string | null;
  vehicleId: string;
  tripId?: string | null;
  type: AlertType;
  lat?: number | null;
  lng?: number | null;
  data?: Record<string, unknown>;
}

@Injectable()
export class AlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private publisher: Redis | null = null;

  constructor(
    private readonly config: ConfigService,
    @Inject(ALERTS_STORE) private readonly store: AlertsStore,
    private readonly dispatcher: NotificationDispatcherService,
  ) {}

  onModuleInit() {
    this.publisher = new Redis({
      host: this.config.get<string>('redis.host') ?? 'localhost',
      port: this.config.get<number>('redis.port') ?? 6379,
      password: this.config.get<string>('redis.password') || undefined,
      maxRetriesPerRequest: 1,
    });
  }

  onModuleDestroy() {
    this.publisher?.disconnect();
  }

  async list(query: ListAlertsDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort ?? '-createdAt', ['createdAt', 'severity', 'status'], 'createdAt');

    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);

    let allowedIds: string[] | undefined;
    if (this.isParent(actor)) {
      allowedIds = await this.store.findParentVisibleAlertIds(actor.userId);
      if (!allowedIds.length) return paginate([], 0, query);
    }

    const date = query.date
      ? {
          dateFrom: new Date(`${query.date.slice(0, 10)}T00:00:00.000Z`),
          dateTo: new Date(`${query.date.slice(0, 10)}T23:59:59.999Z`),
        }
      : {};

    const { rows, total } = await this.store.listAlerts({
      orgId,
      schoolIds: actor.scope === 'SCHOOL' ? actor.schoolIds : undefined,
      type: query.type,
      severity: query.severity,
      status: query.status,
      vehicleId: query.vehicleId,
      ...date,
      allowedIds,
      field,
      direction,
      page: query.page,
      limit: query.limit,
    });
    return paginate(rows.map((row) => this.toPublic(row)), total, query);
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const alert = await this.loadScoped(id, actor);
    return this.toPublic(alert);
  }

  async acknowledge(id: string, dto: AcknowledgeAlertDto, actor: AuthenticatedUser) {
    const alert = await this.loadScoped(id, actor);
    this.assertCanAck(actor, alert);
    if (alert.status === 'RESOLVED') {
      throw AppError.conflict(AlertErrorCodes.ALERT_ALREADY_RESOLVED, 'This alert is already resolved');
    }
    if (alert.status === 'ACKNOWLEDGED') {
      throw AppError.conflict(AlertErrorCodes.ALERT_ALREADY_ACKNOWLEDGED, 'This alert is already acknowledged');
    }
    const acknowledgedAt = new Date();
    await this.store.acknowledgeAlert(alert.id, {
      acknowledgedAt,
      acknowledgedBy: actor.userId,
      ackNote: dto.note ?? null,
    });
    const saved = await this.loadScoped(id, actor);
    this.logger.log(`event alert.acknowledged.v1 ${JSON.stringify({ alertId: saved.id, userId: actor.userId })}`);
    await this.publishBus(saved.organizationId, 'alert.acknowledged.v1', { alertId: saved.id });
    return this.toPublic(saved);
  }

  async resolve(id: string, actor: AuthenticatedUser) {
    const alert = await this.loadScoped(id, actor);
    this.assertCanAck(actor, alert);
    if (alert.status === 'RESOLVED') {
      throw AppError.conflict(AlertErrorCodes.ALERT_ALREADY_RESOLVED, 'This alert is already resolved');
    }
    const now = new Date();
    await this.store.resolveAlert(alert.id, {
      acknowledgedAt: alert.acknowledgedAt ?? now,
      acknowledgedBy: alert.acknowledgedBy ?? actor.userId,
      resolvedAt: now,
      resolvedBy: actor.userId,
    });
    const saved = await this.loadScoped(id, actor);
    this.logger.log(`event alert.resolved.v1 ${JSON.stringify({ alertId: saved.id, userId: actor.userId })}`);
    await this.publishBus(saved.organizationId, 'alert.resolved.v1', { alertId: saved.id });
    return this.toPublic(saved);
  }

  async raiseSos(dto: RaiseSosDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const vehicle = await this.store.findVehicleInOrg(dto.vehicleId, orgId);
    if (!vehicle) throw AppError.notFound(CommonErrorCodes.NOT_FOUND, 'Vehicle not found');
    const assigned = await this.store.isStaffAssigned(vehicle.id, actor.userId);
    const held = new Set(actor.permissions);
    const onTrip = dto.tripId ? await this.store.findTripInOrg(dto.tripId, orgId) : null;
    const assignedToTrip = Boolean(onTrip && (onTrip.driverId === actor.userId || onTrip.attendantId === actor.userId));
    if (!assigned && !assignedToTrip && !held.has(TenantPermissions.ALERT_ACKNOWLEDGE)) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot raise SOS for this vehicle');
    }
    let lat = dto.latitude ?? null;
    let lng = dto.longitude ?? null;
    let locationSource: 'phone' | 'vehicle' = lat != null && lng != null ? 'phone' : 'vehicle';
    if (lat == null || lng == null) {
      const live = await this.store.findLiveLocation(vehicle.id);
      lat = live?.lat ?? null;
      lng = live?.lng ?? null;
      locationSource = 'vehicle';
    }
    return this.raise({
      organizationId: orgId,
      schoolId: vehicle.schoolId,
      vehicleId: vehicle.id,
      tripId: dto.tripId ?? onTrip?.id ?? null,
      type: 'SOS',
      lat,
      lng,
      data: { source: 'app', locationSource, raisedBy: actor.userId },
    });
  }

  async raise(input: RaiseAlertInput) {
    const rules = await this.store.findEnabledRules(input.organizationId, input.type);
    const rule = input.schoolId ? resolveRule(input.schoolId, rules) : rules.find((r) => r.schoolId === null);
    const cooldown = rule?.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS;
    const last = await this.store.findLatestAlertByVehicleType(input.vehicleId, input.type);

    if (isWithinCooldown(input.type, last?.createdAt ?? null, new Date(), cooldown) && last) {
      const data = { ...last.data, count: Number(last.data.count ?? 1) + 1, lastAt: new Date().toISOString() };
      const bumped = await this.store.bumpAlertCount(last.id, data);
      return this.toPublic(bumped ?? { ...last, data });
    }

    const created = await this.store.createAlert({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      vehicleId: input.vehicleId,
      tripId: input.tripId ?? null,
      type: input.type,
      severity: resolveSeverity(input.type, rule?.severity ?? DEFAULT_SEVERITY[input.type]),
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      data: { count: 1, ...input.data },
    });
    this.logger.log(`event alert.created.v1 ${JSON.stringify({ alertId: created.id, type: created.type })}`);
    await this.notify(created, rule ?? null);
    await this.publishBus(input.organizationId, 'alert.created.v1', this.toPublic(created));
    await this.publishLive(input, this.toPublic(created));
    return this.toPublic(created);
  }

  private async notify(alert: AlertsRecord, rule: AlertsRule | null) {
    const eventCode = alert.severity === 'CRITICAL' ? 'ALERT_CRITICAL' : 'ALERT_WARNING';
    const channels = rule?.channels?.length ? rule.channels : DEFAULT_CHANNELS[eventCode];
    const title = `${alert.severity} · ${alert.type}`;
    const userIds = new Set<string>();

    if (rule?.recipientRoleIds?.length) {
      const ids = await this.store.findUserIdsWithRolesInOrg(rule.recipientRoleIds, alert.organizationId);
      for (const id of ids) userIds.add(id);
    } else {
      const ids = await this.store.findActiveUserIdsInOrg(alert.organizationId);
      for (const id of ids) userIds.add(id);
    }

    if (rule && canNotifyParents(alert.type, rule.notifyParents) && alert.tripId) {
      const trip = await this.store.findTripById(alert.tripId);
      if (trip) {
        const ids = await this.store.findGuardianUserIdsOnRoute(trip.routeId);
        for (const id of ids) userIds.add(id);
      }
    }

    await this.dispatcher.dispatch({
      organizationId: alert.organizationId,
      eventCode,
      userIds: [...userIds],
      alertId: alert.id,
      variables: {
        vehicle: alert.registrationNumber ?? 'Vehicle',
        type: alert.type,
        severity: alert.severity,
      },
      channels: channels.filter((c) => c === 'IN_APP' || c === 'PUSH' || c === 'SMS' || c === 'EMAIL') as (
        | 'IN_APP'
        | 'PUSH'
        | 'SMS'
        | 'EMAIL'
      )[],
    });
    this.logger.log(`${title} → ${userIds.size} recipient(s)`);
  }

  private async publishLive(input: RaiseAlertInput, payload: unknown) {
    if (!this.publisher) return;
    const rooms = [
      `org:${input.organizationId}`,
      ...(input.schoolId ? [`school:${input.schoolId}`] : []),
      `vehicle:${input.vehicleId}`,
    ];
    await this.publisher.publish(
      `live:${input.organizationId}`,
      JSON.stringify({ type: 'alert.new', rooms, data: payload }),
    );
  }

  private async publishBus(orgId: string, type: string, data: unknown) {
    if (!this.publisher) return;
    await this.publisher.publish('alerts.events', JSON.stringify({ type, organizationId: orgId, data }));
  }

  private async loadScoped(id: string, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const alert = await this.store.findAlertInOrg(id, orgId);
    if (!alert) throw AppError.notFound(AlertErrorCodes.ALERT_NOT_FOUND, 'Alert not found');
    if (actor.scope === 'SCHOOL' && alert.schoolId && !actor.schoolIds.includes(alert.schoolId)) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this alert');
    }
    if (this.isParent(actor)) {
      const allowed = await this.store.findParentVisibleAlertIds(actor.userId);
      if (!allowed.includes(alert.id)) {
        throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this alert');
      }
    }
    return alert;
  }

  private assertCanAck(actor: AuthenticatedUser, alert: AlertsRecord) {
    const held = new Set(actor.permissions);
    if (!held.has(TenantPermissions.ALERT_ACKNOWLEDGE)) {
      throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You cannot acknowledge alerts');
    }
    if (actor.scope === 'SCHOOL' && alert.schoolId && !actor.schoolIds.includes(alert.schoolId)) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot acknowledge this alert');
    }
  }

  private isParent(actor: AuthenticatedUser) {
    const held = new Set(actor.permissions);
    return held.has(TenantPermissions.ALERT_VIEW) && !held.has(TenantPermissions.VEHICLE_VIEW);
  }

  private requireOrg(actor: AuthenticatedUser) {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }

  private toPublic(alert: AlertsRecord) {
    return {
      id: alert.id,
      organizationId: alert.organizationId,
      schoolId: alert.schoolId,
      vehicleId: alert.vehicleId,
      registrationNumber: alert.registrationNumber,
      tripId: alert.tripId,
      type: alert.type,
      severity: alert.severity,
      status: alert.status,
      lat: alert.lat,
      lng: alert.lng,
      data: alert.data,
      createdAt: alert.createdAt.toISOString(),
      acknowledgedAt: alert.acknowledgedAt?.toISOString() ?? null,
      acknowledgedBy: alert.acknowledgedBy,
      acknowledgerName: alert.acknowledgerName,
      ackNote: alert.ackNote,
      resolvedAt: alert.resolvedAt?.toISOString() ?? null,
      resolvedBy: alert.resolvedBy,
    };
  }
}
