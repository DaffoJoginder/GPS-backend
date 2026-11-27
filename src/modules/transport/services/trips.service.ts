import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CommonErrorCodes, RbacErrorCodes, TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CancelTripDto } from '../dto/cancel-trip.dto.js';
import type { GenerateTripsDto } from '../dto/generate-trips.dto.js';
import type { ListTripsDto } from '../dto/list-trips.dto.js';
import type { ReassignTripDto } from '../dto/reassign-trip.dto.js';
import type { TrackTripPositionsDto } from '../dto/track-positions.dto.js';
import {
  TRANSPORT_STORE,
  type TransportTrip,
  type TransportStore,
} from '../persistence/transport.store.js';
import { calendarDateInTimeZone } from '../utils/clock.util.js';
import { applyPositionToStops, lastStopResolved, type TrackedStop } from '../utils/stop-detection.util.js';
import { assertCanOperateTrip, assertCanViewTrip } from '../utils/trip-access.util.js';
import { hasMissedStart, shouldAutoEndOnTimeout, shouldAutoStart } from '../utils/trip-timing.util.js';
import { TripNotificationsService } from '../../notifications/services/trip-notifications.service.js';
import { TripSchedulerService } from './trip-scheduler.service.js';

@Injectable()
export class TripsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TripsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(TRANSPORT_STORE) private readonly store: TransportStore,
    private readonly scheduler: TripSchedulerService,
    private readonly tripNotifications: TripNotificationsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      this.lifecycleTick().catch((error) => this.logger.warn(error.message));
    }, 30_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async list(query: ListTripsDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['plannedStart', 'createdAt', 'status'], 'plannedStart');
    const date = (query.date ?? calendarDateInTimeZone(new Date(), 'Asia/Kolkata')).slice(0, 10);
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);
    if (query.schoolId) assertSchoolAccessible(actor, query.schoolId);

    const { rows, total } = await this.store.listTripsOnDate({
      organizationId: orgId,
      tripDate: date,
      schoolIds: actor.scope === 'SCHOOL' && !query.schoolId ? actor.schoolIds : undefined,
      schoolId: query.schoolId,
      status: query.status,
      sortField: field,
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(rows.map((row) => this.toListItem(row)), total, query);
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(id, actor, true);
    assertCanViewTrip(actor, trip);
    const stops = (trip.stopEvents ?? []).slice().sort((a, b) => a.sequence - b.sequence);
    return {
      ...this.toListItem(trip),
      warning: trip.warning,
      endedAt: trip.endedAt,
      stops: stops.map((row) => ({
        stopId: row.stopId,
        sequence: row.sequence,
        name: row.stop?.name,
        latitude: row.stop?.latitude,
        longitude: row.stop?.longitude,
        radiusMeters: row.stop?.radiusMeters,
        scheduledAt: row.scheduledAt,
        arrivedAt: row.arrivedAt,
        departedAt: row.departedAt,
        delaySeconds: row.delaySeconds,
        status: row.status,
      })),
    };
  }

  async start(id: string, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(id, actor);
    assertCanOperateTrip(actor, trip);
    if (trip.status === 'IN_PROGRESS') {
      throw AppError.conflict(TransportErrorCodes.TRIP_ALREADY_STARTED, 'This trip has already started');
    }
    if (trip.status !== 'SCHEDULED') {
      throw AppError.conflict(TransportErrorCodes.TRIP_ALREADY_ENDED, 'This trip cannot be started');
    }
    const started = { ...trip, status: 'IN_PROGRESS' as const, startedAt: new Date() };
    await this.store.updateTrip(trip.id, { status: started.status, startedAt: started.startedAt });
    this.logger.log(`event trip.started.v1 ${JSON.stringify({ tripId: trip.id })}`);
    await this.tripNotifications.onTripStarted(started as never).catch((err) => this.logger.warn(err.message));
    return this.detail(trip.id, actor);
  }

  async end(id: string, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(id, actor);
    assertCanOperateTrip(actor, trip);
    if (trip.status !== 'IN_PROGRESS') {
      throw AppError.conflict(TransportErrorCodes.TRIP_NOT_IN_PROGRESS, 'This trip is not in progress');
    }
    return this.complete(trip, actor, null);
  }

  async cancel(id: string, dto: CancelTripDto, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(id, actor);
    if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED' || trip.status === 'MISSED') {
      throw AppError.conflict(TransportErrorCodes.TRIP_ALREADY_ENDED, 'This trip has already ended');
    }
    await this.store.updateTrip(trip.id, {
      status: 'CANCELLED',
      endedAt: new Date(),
      warning: dto.reason ?? trip.warning,
    });
    return this.detail(trip.id, actor);
  }

  async reassign(id: string, dto: ReassignTripDto, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(id, actor);
    if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED' || trip.status === 'MISSED') {
      throw AppError.conflict(TransportErrorCodes.TRIP_ALREADY_ENDED, 'This trip has already ended');
    }
    const patch: { vehicleId?: string; driverId?: string; attendantId?: string | null } = {};
    if (dto.vehicleId) {
      const vehicle = await this.store.findVehicleInOrg(dto.vehicleId, actor.organizationId!);
      if (!vehicle) {
        throw AppError.notFound(CommonErrorCodes.NOT_FOUND, 'Vehicle not found');
      }
      patch.vehicleId = vehicle.id;
    }
    if (dto.driverId) {
      const driver = await this.store.findDriverInOrg(dto.driverId, actor.organizationId!);
      if (!driver) throw AppError.notFound(CommonErrorCodes.NOT_FOUND, 'Driver not found');
      patch.driverId = driver.id;
    }
    if (dto.attendantId !== undefined) patch.attendantId = dto.attendantId ?? null;
    await this.store.updateTrip(trip.id, patch);
    return this.detail(trip.id, actor);
  }

  async generate(dto: GenerateTripsDto, actor: AuthenticatedUser) {
    this.requireOrg(actor);
    if (dto.schoolId) assertSchoolAccessible(actor, dto.schoolId);
    return this.scheduler.generateForDate(dto.date.slice(0, 10), dto.schoolId);
  }

  async applyPositions(id: string, dto: TrackTripPositionsDto, actor: AuthenticatedUser) {
    let trip = await this.loadTrip(id, actor, true);
    const samples = dto.samples.map((sample, index) => ({
      latitude: sample.latitude,
      longitude: sample.longitude,
      speedKmph: sample.speedKmph,
      at: sample.at ? new Date(sample.at) : new Date(Date.now() + index * 1000),
    }));

    for (const sample of samples) {
      trip = await this.loadTrip(id, actor, true);
      if (trip.status === 'SCHEDULED' && trip.plannedStart && shouldAutoStart(trip.plannedStart, sample.at, sample.speedKmph)) {
        trip = { ...trip, status: 'IN_PROGRESS', startedAt: sample.at };
        await this.store.updateTrip(trip.id, { status: 'IN_PROGRESS', startedAt: sample.at });
        this.logger.log(`event trip.started.v1 ${JSON.stringify({ tripId: trip.id, auto: true })}`);
        await this.tripNotifications.onTripStarted(trip as never).catch((err) => this.logger.warn(err.message));
      }
      if (trip.status !== 'IN_PROGRESS') continue;

      const tracked: TrackedStop[] = (trip.stopEvents ?? [])
        .slice()
        .sort((a, b) => a.sequence - b.sequence)
        .map((row) => ({
          stopId: row.stopId,
          sequence: row.sequence,
          latitude: row.stop.latitude,
          longitude: row.stop.longitude,
          radiusMeters: row.stop.radiusMeters,
          status: row.status,
          dwellStartedAt: row.dwellStartedAt,
          arrivedAt: row.arrivedAt,
          departedAt: row.departedAt,
          delaySeconds: row.delaySeconds,
          scheduledAt: row.scheduledAt,
        }));
      const next = applyPositionToStops(tracked, sample);
      for (const [index, row] of (trip.stopEvents ?? []).slice().sort((a, b) => a.sequence - b.sequence).entries()) {
        const updated = next[index];
        const previous = row.status;
        await this.store.updateStopEvent(row.id, {
          status: updated.status,
          dwellStartedAt: updated.dwellStartedAt,
          arrivedAt: updated.arrivedAt,
          departedAt: updated.departedAt,
          delaySeconds: updated.delaySeconds,
        });
        if (previous !== 'ARRIVED' && updated.status === 'ARRIVED') {
          this.logger.log(`event trip.stop_arrived.v1 ${JSON.stringify({ tripId: trip.id, stopId: row.stopId })}`);
        }
        if (previous !== 'DEPARTED' && updated.status === 'DEPARTED') {
          this.logger.log(`event trip.stop_departed.v1 ${JSON.stringify({ tripId: trip.id, stopId: row.stopId })}`);
        }
      }
      if (lastStopResolved(next)) {
        await this.complete(trip, actor, null);
        break;
      }
    }
    return this.detail(id, actor);
  }

  async lifecycleTick(now = new Date()) {
    const open = await this.store.listOpenTrips();
    for (const trip of open) {
      if (trip.status === 'SCHEDULED' && trip.plannedStart && hasMissedStart(trip.plannedStart, now, false)) {
        await this.store.updateTrip(trip.id, {
          status: 'MISSED',
          endedAt: now,
          warning: 'Not started 60 minutes after the planned start',
        });
        this.logger.log(`event trip.missed.v1 ${JSON.stringify({ tripId: trip.id })}`);
      }
      if (trip.status === 'IN_PROGRESS' && trip.plannedEnd && shouldAutoEndOnTimeout(trip.plannedEnd, now)) {
        await this.store.updateTrip(trip.id, {
          status: 'COMPLETED',
          endedAt: now,
          warning: 'Auto-ended 2 hours after the planned end',
        });
        this.logger.log(`event trip.completed.v1 ${JSON.stringify({ tripId: trip.id, timeout: true })}`);
      }
    }
  }

  private async complete(trip: TransportTrip, actor: AuthenticatedUser, warning: string | null) {
    await this.store.updateTrip(trip.id, {
      status: 'COMPLETED',
      endedAt: new Date(),
      ...(warning ? { warning } : {}),
    });
    this.logger.log(`event trip.completed.v1 ${JSON.stringify({ tripId: trip.id })}`);
    return this.detail(trip.id, actor);
  }

  private async loadTrip(id: string, actor: AuthenticatedUser, withStops = false) {
    const trip = await this.store.findTripById(id, withStops);
    if (!trip || trip.organizationId !== actor.organizationId) {
      throw AppError.notFound(TransportErrorCodes.TRIP_NOT_FOUND, 'Trip not found');
    }
    assertSchoolAccessible(actor, trip.schoolId);
    return trip;
  }

  private toListItem(trip: TransportTrip) {
    return {
      id: trip.id,
      routeId: trip.routeId,
      routeName: trip.route?.name,
      routeCode: trip.route?.code,
      schoolId: trip.schoolId,
      tripDate: trip.tripDate,
      status: trip.status,
      vehicleId: trip.vehicleId,
      vehicleRegistration: trip.vehicle?.registrationNumber ?? null,
      driverId: trip.driverId,
      driverName: trip.driver?.name ?? null,
      attendantId: trip.attendantId,
      plannedStart: trip.plannedStart,
      plannedEnd: trip.plannedEnd,
      startedAt: trip.startedAt,
    };
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }
}
