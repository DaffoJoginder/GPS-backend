import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import { RbacErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { CreateLeaveDto } from '../../students/dto/create-leave.dto.js';
import { maskPhone } from '../utils/mask-phone.util.js';
import { resolveParentTripPhase } from '../utils/trip-status.util.js';
import type { UpdateParentProfileDto } from '../dto/update-parent-profile.dto.js';
import {
  PARENT_STORE,
  type ParentAssignment,
  type ParentStore,
  type ParentStudent,
  type ParentTrip,
} from '../persistence/parent.store.js';

@Injectable()
export class ParentService {
  constructor(@Inject(PARENT_STORE) private readonly store: ParentStore) {}

  async children(actor: AuthenticatedUser) {
    const rows = await this.store.findLinkedActiveStudents(actor.userId);
    return { data: await Promise.all(rows.map((student) => this.toChildCard(student))) };
  }

  async trip(studentId: string, actor: AuthenticatedUser) {
    const student = await this.requireLinked(studentId, actor);
    const assignment = await this.store.findCurrentAssignment(student.id);
    const { active, next } = await this.tripsForAssignment(assignment);
    const trip = active ?? null;
    const direction = trip?.route?.direction === 'DROP' ? 'DROP' : 'PICKUP';
    const childStopId =
      direction === 'DROP' ? assignment?.dropStopId ?? null : assignment?.pickupStopId ?? null;
    const events = (trip?.stopEvents ?? []).slice().sort((a, b) => a.sequence - b.sequence);
    const childEvent = events.find((e) => e.stopId === childStopId);
    const last = events[events.length - 1];
    const phase = resolveParentTripPhase({
      tripStatus: trip?.status,
      direction,
      childStopStatus: childEvent?.status ?? null,
      lastStopStatus: last?.status ?? null,
    });
    const live = trip?.status === 'IN_PROGRESS' && trip.vehicleId ? await this.store.findLiveStatus(trip.vehicleId) : null;
    const driver = await this.driverFor(trip);
    const org = student.organizationId ? await this.store.findOrganization(student.organizationId) : null;
    const school = await this.store.findSchool(student.schoolId);
    const showPhone = org?.defaultSettings?.showDriverPhone === true;

    return {
      studentId: student.id,
      phase,
      nextTripAt: next?.plannedStart?.toISOString() ?? null,
      trip: trip
        ? {
            id: trip.id,
            status: trip.status,
            direction,
            startedAt: trip.startedAt?.toISOString() ?? null,
            plannedStart: trip.plannedStart?.toISOString() ?? null,
            route: trip.route
              ? { id: trip.route.id, code: trip.route.code, name: trip.route.name }
              : null,
          }
        : null,
      vehicle: trip?.vehicle ? { id: trip.vehicle.id, registrationNumber: trip.vehicle.registrationNumber } : null,
      driver: driver
        ? {
            name: driver.name,
            phone: showPhone ? driver.phone : maskPhone(driver.phone),
            phoneVisible: showPhone,
            callVia: school?.contacts?.phone ?? org?.contactPhone ?? null,
          }
        : null,
      childStopId,
      stops: events.map((row) => ({
        stopId: row.stopId,
        name: row.name,
        sequence: row.sequence,
        status: row.status,
        isChildStop: row.stopId === childStopId,
        latitude: row.latitude,
        longitude: row.longitude,
      })),
      live:
        live && live.lat != null && live.lng != null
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

  async live(studentId: string, actor: AuthenticatedUser) {
    const student = await this.requireLinked(studentId, actor);
    const assignment = await this.store.findCurrentAssignment(student.id);
    const { active } = await this.tripsForAssignment(assignment);
    if (!active || active.status !== 'IN_PROGRESS' || !active.vehicleId) {
      return { studentId: student.id, tripId: null, lat: null, lng: null, speedKmph: null, heading: null, recordedAt: null };
    }
    const live = await this.store.findLiveStatus(active.vehicleId);
    return {
      studentId: student.id,
      tripId: active.id,
      lat: live?.lat ?? null,
      lng: live?.lng ?? null,
      speedKmph: live?.speedKmph ?? null,
      heading: live?.heading ?? null,
      recordedAt: live?.recordedAt?.toISOString() ?? null,
    };
  }

  async history(studentId: string, actor: AuthenticatedUser) {
    await this.requireLinked(studentId, actor);
    throw new NotImplementedException('PAR-12');
  }

  async createLeave(studentId: string, _dto: CreateLeaveDto, actor: AuthenticatedUser) {
    await this.requireLinked(studentId, actor);
    throw new NotImplementedException('PAR-13');
  }

  async profile(actor: AuthenticatedUser) {
    const user = await this.store.requireUser(actor.userId);
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      preferredLanguage: user.preferredLanguage ?? 'en',
    };
  }

  async updateProfile(dto: UpdateParentProfileDto, actor: AuthenticatedUser) {
    await this.store.requireUser(actor.userId);
    if (dto.preferredLanguage) await this.store.updateUserLanguage(actor.userId, dto.preferredLanguage);
    return this.profile(actor);
  }

  private async requireLinked(studentId: string, actor: AuthenticatedUser) {
    const link = await this.store.findGuardianLink(actor.userId, studentId);
    const student = await this.store.findActiveStudent(studentId);
    if (!link || !student || student.status !== 'ACTIVE') {
      throw AppError.forbidden(RbacErrorCodes.SCOPE_OUT_OF_BOUNDS, 'You cannot access this student');
    }
    return student;
  }

  private async tripsForAssignment(assignment: ParentAssignment | null) {
    if (!assignment) return { active: null as ParentTrip | null, next: null as ParentTrip | null };
    const routeIds = [assignment.pickupRouteId, assignment.dropRouteId].filter(Boolean);
    const [active, next] = await Promise.all([
      this.store.findActiveTripForRoutes(routeIds),
      this.store.findNextScheduledTripForRoutes(routeIds),
    ]);
    return { active, next };
  }

  private async toChildCard(student: ParentStudent) {
    const assignment = await this.store.findCurrentAssignment(student.id);
    const { active, next } = await this.tripsForAssignment(assignment);
    const direction = active?.route?.direction === 'DROP' ? 'DROP' : 'PICKUP';
    const childStopId =
      direction === 'DROP' ? assignment?.dropStopId ?? null : assignment?.pickupStopId ?? null;
    const events = (active?.stopEvents ?? []).slice().sort((a, b) => a.sequence - b.sequence);
    const childEvent = events.find((e) => e.stopId === childStopId);
    const last = events[events.length - 1];
    const phase = resolveParentTripPhase({
      tripStatus: active?.status,
      direction,
      childStopStatus: childEvent?.status ?? null,
      lastStopStatus: last?.status ?? null,
    });
    const preview = active ?? next;
    return {
      id: student.id,
      name: `${student.firstName} ${student.lastName}`.trim(),
      admissionNo: student.admissionNo,
      className: student.className,
      section: student.section,
      pickup: assignment
        ? {
            routeId: assignment.pickupRouteId,
            routeCode: assignment.pickupRoute?.code ?? null,
            routeName: assignment.pickupRoute?.name ?? null,
            stopId: assignment.pickupStopId,
            stopName: assignment.pickupStop?.name ?? null,
          }
        : null,
      drop: assignment
        ? {
            routeId: assignment.dropRouteId,
            routeCode: assignment.dropRoute?.code ?? null,
            routeName: assignment.dropRoute?.name ?? null,
            stopId: assignment.dropStopId,
            stopName: assignment.dropStop?.name ?? null,
          }
        : null,
      trip: {
        id: preview?.id ?? null,
        status: active?.status ?? preview?.status ?? null,
        phase,
        nextAt: next?.plannedStart?.toISOString() ?? null,
        vehicleRegistration: preview?.vehicle?.registrationNumber ?? null,
        routeCode: preview?.route?.code ?? assignment?.pickupRoute?.code ?? null,
      },
    };
  }

  private async driverFor(trip: ParentTrip | null) {
    if (!trip) return null;
    if (trip.driver) return trip.driver;
    if (!trip.vehicleId) return null;
    return this.store.findPrimaryDriver(trip.vehicleId);
  }
}
