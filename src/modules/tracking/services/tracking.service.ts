import { Inject, Injectable } from '@nestjs/common';
import { CommonErrorCodes, RbacErrorCodes, TelemetryErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { downsampleByInterval, downsampleDouglasPeucker } from '../../../workers/telemetry/pipeline/downsample.util.js';
import { assertCanViewTrip } from '../../transport/utils/trip-access.util.js';
import type { DistanceQueryDto } from '../dto/distance-query.dto.js';
import type { HistoryQueryDto } from '../dto/history-query.dto.js';
import {
  TRACKING_STORE,
  type TrackingStopEvent,
  type TrackingStore,
  type TrackingTrip,
  type TrackingVehicle,
} from '../persistence/tracking.store.js';
import { assertValidHistoryRange } from '../utils/history-range.util.js';
import { canSeeLive, isParentViewer, orgScopeForActor } from '../utils/vehicle-scope.util.js';

@Injectable()
export class TrackingService {
  constructor(@Inject(TRACKING_STORE) private readonly store: TrackingStore) {}

  async live(actor: AuthenticatedUser) {
    const vehicles = await this.scopedVehicles(actor);
    const ids = vehicles.map((vehicle) => vehicle.id);
    const [statuses, trips, drivers] = await Promise.all([
      this.store.findLiveStatuses(ids),
      this.store.findInProgressTripsForVehicles(ids),
      this.store.findStaffOnVehicles(ids),
    ]);
    const byId = new Map(statuses.map((status) => [status.vehicleId, status]));
    const tripByVehicle = new Map(
      trips.filter((trip) => trip.vehicleId).map((trip) => [trip.vehicleId as string, trip]),
    );

    return {
      data: vehicles.map((vehicle) => {
        const status = byId.get(vehicle.id);
        const trip = tripByVehicle.get(vehicle.id);
        const driver =
          drivers.find((row) => row.vehicleId === vehicle.id && row.assignmentRole === 'PRIMARY')?.user
          ?? trip?.driver
          ?? null;
        const events = (trip?.stopEvents ?? []).slice().sort((a, b) => a.sequence - b.sequence);
        const reached = events.filter((event) => event.status !== 'PENDING').length;
        const next = events.find((event) => event.status === 'PENDING' || event.status === 'ARRIVED');
        return {
          vehicleId: vehicle.id,
          registrationNumber: vehicle.registrationNumber,
          schoolId: vehicle.schoolId,
          schoolName: vehicle.schoolName,
          imei: status?.imei ?? null,
          lat: status?.lat ?? null,
          lng: status?.lng ?? null,
          speedKmph: status?.speedKmph ?? null,
          heading: status?.heading ?? null,
          ignition: status?.ignition ?? null,
          batteryVoltage: status?.batteryVoltage ?? null,
          gsmSignal: status?.gsmSignal ?? null,
          satellites: status?.satellites ?? null,
          gpsValid: status?.gpsValid ?? null,
          movementState: status?.movementState ?? 'OFFLINE',
          recordedAt: status?.recordedAt?.toISOString() ?? null,
          updatedAt: status?.updatedAt?.toISOString() ?? null,
          locationSource: status?.locationSource ?? null,
          accuracyM: status?.accuracyM ?? null,
          driver: driver ? { id: driver.id, name: driver.name } : null,
          route: trip?.route ?? null,
          trip: trip
            ? {
                id: trip.id,
                status: trip.status,
                reached,
                total: events.length,
                nextStopName: next?.name ?? null,
              }
            : null,
        };
      }),
    };
  }

  async vehicleLive(vehicleId: string, actor: AuthenticatedUser) {
    const snapshot = await this.live(actor);
    const row = snapshot.data.find((vehicle) => vehicle.vehicleId === vehicleId);
    if (!row) throw AppError.notFound(TelemetryErrorCodes.VEHICLE_NOT_FOUND, 'Vehicle not found');
    return row;
  }

  async vehicleHistory(vehicleId: string, dto: HistoryQueryDto, actor: AuthenticatedUser) {
    await this.assertCanReadHistory(vehicleId, actor);
    const from = new Date(dto.from);
    const to = new Date(dto.to);
    assertValidHistoryRange(from, to);

    const [{ points, speeds, pointCount }, events] = await Promise.all([
      this.loadPoints(vehicleId, from, to),
      this.store.findStopEventsForVehicle(vehicleId, from, to),
    ]);

    return {
      vehicleId,
      from: from.toISOString(),
      to: to.toISOString(),
      pointCount,
      points,
      speeds,
      events: events.map((event) => this.toEventDto(event)),
    };
  }

  async tripPath(tripId: string, actor: AuthenticatedUser) {
    const trip = await this.store.findTripById(tripId);
    if (!trip || trip.organizationId !== actor.organizationId) {
      throw AppError.notFound(TelemetryErrorCodes.TRIP_NOT_FOUND, 'Trip not found');
    }
    const parentOk = await this.isParentOnTrip(actor, trip);
    if (!parentOk) assertCanViewTrip(actor, trip);

    const from = trip.startedAt ?? trip.plannedStart ?? trip.createdAt;
    const to = trip.endedAt ?? new Date();
    if (!trip.vehicleId) {
      return { tripId: trip.id, points: [], events: this.tripEvents(trip), vehicleId: null };
    }

    const { points } = await this.loadPoints(trip.vehicleId, from, to);
    return {
      tripId: trip.id,
      vehicleId: trip.vehicleId,
      routeId: trip.routeId,
      status: trip.status,
      points,
      events: this.tripEvents(trip),
    };
  }

  async vehicleDistance(vehicleId: string, dto: DistanceQueryDto, actor: AuthenticatedUser) {
    await this.assertCanReadHistory(vehicleId, actor);
    const day = dto.date.slice(0, 10);
    const distanceM = await this.store.findDailyDistanceM(vehicleId, day);
    return {
      vehicleId,
      date: day,
      distanceM,
      distanceKm: Math.round((distanceM / 1000) * 100) / 100,
    };
  }

  async parentRouteContext(actor: AuthenticatedUser, routeId: string) {
    const links = new Set(await this.store.findGuardianRouteIds(actor.userId));
    if (!links.has(routeId)) return { isGuardianOfStudentOnRoute: false };
    const active = await this.store.hasInProgressTripOnRoute(routeId);
    return { isGuardianOfStudentOnRoute: active };
  }

  private async scopedVehicles(actor: AuthenticatedUser): Promise<TrackingVehicle[]> {
    if (!canSeeLive(actor)) {
      throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You cannot view live tracking');
    }

    if (isParentViewer(actor)) {
      const routeIds = await this.store.findGuardianRouteIds(actor.userId);
      return this.store.findVehiclesOnActiveRoutes(routeIds);
    }

    const held = new Set(actor.permissions);
    if (!held.has(TenantPermissions.TRACKING_LIVE) && held.has(TenantPermissions.TRACKING_LIVE_OWN)) {
      return this.store.findVehiclesAssignedToUser(actor.userId);
    }

    const scope = orgScopeForActor(actor);
    if (!scope) return [];
    return this.store.findVehiclesInOrg(scope);
  }

  private async assertCanReadHistory(vehicleId: string, actor: AuthenticatedUser) {
    const vehicle = await this.store.findVehicleById(vehicleId);
    if (!vehicle || vehicle.organizationId !== actor.organizationId) {
      throw AppError.notFound(TelemetryErrorCodes.VEHICLE_NOT_FOUND, 'Vehicle not found');
    }
    if (actor.scope === 'SCHOOL' && vehicle.schoolId && !actor.schoolIds.includes(vehicle.schoolId)) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this vehicle');
    }
    const held = new Set(actor.permissions);
    if (held.has(TenantPermissions.TRACKING_HISTORY)) return;
    if (held.has(TenantPermissions.TRACKING_LIVE_OWN)) {
      const assigned = await this.store.isStaffAssigned(vehicleId, actor.userId);
      if (assigned) return;
    }
    throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You cannot view history');
  }

  private async isParentOnTrip(actor: AuthenticatedUser, trip: TrackingTrip) {
    if (!isParentViewer(actor)) return false;
    const routes = new Set(await this.store.findGuardianRouteIds(actor.userId));
    return routes.has(trip.routeId);
  }

  private async loadPoints(vehicleId: string, from: Date, to: Date) {
    const track = await this.store.findPositions(vehicleId, from, to);
    const simplified = downsampleDouglasPeucker(downsampleByInterval(track, 5), 0.00025);
    return {
      pointCount: track.length,
      points: simplified.map((point) => ({
        lat: point.lat,
        lng: point.lng,
        recordedAt: point.recordedAt.toISOString(),
      })),
      speeds: simplified.map((point, i) => ({
        t: point.recordedAt.toISOString(),
        speedKmph:
          (point as { speedKmph?: number | null }).speedKmph
          ?? track[Math.min(i, track.length - 1)]?.speedKmph
          ?? null,
      })),
    };
  }

  private tripEvents(trip: TrackingTrip) {
    return trip.stopEvents
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .map((event) => this.toEventDto(event));
  }

  private toEventDto(event: TrackingStopEvent) {
    return {
      stopId: event.stopId,
      name: event.name,
      status: event.status,
      sequence: event.sequence,
      scheduledAt: event.scheduledAt.toISOString(),
      arrivedAt: event.arrivedAt?.toISOString() ?? null,
      lat: event.lat,
      lng: event.lng,
    };
  }
}
