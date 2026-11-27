import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import { RbacErrorCodes, TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { AlertsService } from '../../alerts/services/alerts.service.js';
import type { RaiseSosDto } from '../../alerts/dto/raise-sos.dto.js';
import { BoardingService, type AttendanceMarkInput } from '../../students/services/boarding.service.js';
import { calendarDateInTimeZone } from '../../transport/utils/clock.util.js';
import { TripsService } from '../../transport/services/trips.service.js';
import { isAssignedToFieldTrip } from '../utils/field-assignment.util.js';
import { canStartWithoutApproval } from '../utils/start-window.util.js';
import { FIELD_STORE, type FieldStore, type FieldTrip } from '../persistence/field.store.js';

@Injectable()
export class FieldService {
  constructor(
    @Inject(FIELD_STORE) private readonly store: FieldStore,
    private readonly boarding: BoardingService,
    private readonly tripsService: TripsService,
    private readonly alerts: AlertsService,
  ) {}

  async today(actor: AuthenticatedUser) {
    const date = await this.todayDate(actor);
    const trips = await this.store.findTripsOnDate(actor.organizationId!, date);
    const scoped = trips.filter((trip) => actor.scope !== 'SCHOOL' || actor.schoolIds.includes(trip.schoolId));
    const assigned = await this.filterAssigned(scoped, actor);
    return { date, data: assigned.map((trip) => this.toListItem(trip, actor)) };
  }

  async detail(tripId: string, actor: AuthenticatedUser) {
    const trip = await this.loadAssigned(tripId, actor, true);
    const roster = await this.boarding.roster(tripId, actor);
    const live = trip.vehicleId ? await this.store.findLiveStatus(trip.vehicleId) : null;
    const held = new Set(actor.permissions);
    return {
      ...this.toListItem(trip, actor),
      direction: trip.routeDirection ?? 'PICKUP',
      startedAt: trip.startedAt?.toISOString() ?? null,
      endedAt: trip.endedAt?.toISOString() ?? null,
      canStart: held.has(TenantPermissions.TRIP_OPERATE) && trip.status === 'SCHEDULED',
      canEnd: held.has(TenantPermissions.TRIP_OPERATE) && trip.status === 'IN_PROGRESS',
      startNeedsApproval:
        trip.status === 'SCHEDULED' &&
        !held.has(TenantPermissions.TRIP_VIEW) &&
        !canStartWithoutApproval(trip.plannedStart),
      stops: (trip.stopEvents ?? [])
        .slice()
        .sort((a, b) => a.sequence - b.sequence)
        .map((row) => ({
          stopId: row.stopId,
          name: row.name,
          sequence: row.sequence,
          scheduledAt: row.scheduledAt.toISOString(),
          status: row.status,
          latitude: row.latitude,
          longitude: row.longitude,
        })),
      roster,
      live:
        live?.lat != null && live.lng != null
          ? {
              lat: live.lat,
              lng: live.lng,
              speedKmph: live.speedKmph,
              heading: live.heading,
              recordedAt: live.recordedAt?.toISOString() ?? null,
            }
          : null,
    };
  }

  async start(tripId: string, actor: AuthenticatedUser) {
    const trip = await this.loadAssigned(tripId, actor);
    const held = new Set(actor.permissions);
    if (!held.has(TenantPermissions.TRIP_VIEW) && !canStartWithoutApproval(trip.plannedStart)) {
      throw AppError.conflict(
        TransportErrorCodes.TRIP_START_NEEDS_APPROVAL,
        'Start is outside the 30-minute-before / 60-minute-after window. Ask a transport manager to approve.',
      );
    }
    return this.tripsService.start(tripId, actor);
  }

  async end(tripId: string, actor: AuthenticatedUser) {
    await this.loadAssigned(tripId, actor);
    return this.tripsService.end(tripId, actor);
  }

  async boardingMarks(tripId: string, marks: AttendanceMarkInput[], actor: AuthenticatedUser) {
    await this.loadAssigned(tripId, actor);
    return this.boarding.markMany(tripId, marks, actor);
  }

  async sos(dto: RaiseSosDto, actor: AuthenticatedUser) {
    return this.alerts.raiseSos(dto, actor);
  }

  incidents(): never {
    throw new NotImplementedException('FLD-10');
  }

  incidentReport(): never {
    throw new NotImplementedException('FLD-11');
  }

  private async todayDate(actor: AuthenticatedUser) {
    const schoolId = actor.schoolIds[0];
    const timezone = schoolId ? await this.store.findSchoolTimezone(schoolId) : null;
    return calendarDateInTimeZone(new Date(), timezone || 'Asia/Kolkata');
  }

  private async filterAssigned(trips: FieldTrip[], actor: AuthenticatedUser) {
    const vehicleIds = [...new Set(trips.map((trip) => trip.vehicleId).filter((id): id is string => Boolean(id)))];
    const staff = vehicleIds.length ? await this.store.findStaffOnVehicles(vehicleIds) : [];
    return trips.filter((trip) =>
      isAssignedToFieldTrip(
        actor.userId,
        trip,
        staff
          .filter((row) => row.vehicleId === trip.vehicleId)
          .map((row) => ({ userId: row.userId, assignmentRole: row.assignmentRole })),
      ),
    );
  }

  private async loadAssigned(tripId: string, actor: AuthenticatedUser, withStops = false) {
    const trip = await this.store.findTripById(tripId, withStops);
    if (!trip || trip.organizationId !== actor.organizationId) {
      throw AppError.notFound(TransportErrorCodes.TRIP_NOT_FOUND, 'Trip not found');
    }
    if (actor.scope === 'SCHOOL' && !actor.schoolIds.includes(trip.schoolId)) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot view this trip');
    }
    const staff = trip.vehicleId ? await this.store.findStaffOnVehicles([trip.vehicleId]) : [];
    if (
      !isAssignedToFieldTrip(
        actor.userId,
        trip,
        staff.map((row) => ({ userId: row.userId, assignmentRole: row.assignmentRole })),
      )
    ) {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot view this trip');
    }
    return trip;
  }

  private toListItem(trip: FieldTrip, actor: AuthenticatedUser) {
    const held = new Set(actor.permissions);
    return {
      id: trip.id,
      status: trip.status,
      tripDate: trip.tripDate,
      plannedStart: trip.plannedStart?.toISOString() ?? null,
      plannedEnd: trip.plannedEnd?.toISOString() ?? null,
      vehicleId: trip.vehicleId,
      vehicleRegistration: trip.vehicleRegistration,
      routeId: trip.routeId,
      routeCode: trip.routeCode,
      routeName: trip.routeName,
      direction: trip.routeDirection ?? 'PICKUP',
      role: trip.driverId === actor.userId ? 'DRIVER' : trip.attendantId === actor.userId ? 'ATTENDANT' : held.has(TenantPermissions.TRIP_OPERATE) ? 'DRIVER' : 'ATTENDANT',
    };
  }
}
