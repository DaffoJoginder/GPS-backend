import { Inject, Injectable } from '@nestjs/common';
import { StudentErrorCodes, TransportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { isOverCapacity } from '../../fleet/utils/seating-capacity.util.js';
import { TripNotificationsService } from '../../notifications/services/trip-notifications.service.js';
import { assertCanViewTrip } from '../../transport/utils/trip-access.util.js';
import type { MarkBoardingDto } from '../dto/mark-boarding.dto.js';
import {
  STUDENTS_STORE,
  type StudentsTrip,
  type StudentsStore,
} from '../persistence/students.store.js';
import {
  assertValidAttendanceTransition,
  attendanceStateFromEvents,
  type AttendanceEvent,
  type AttendanceState,
} from '../utils/attendance.util.js';

export interface AttendanceMarkInput {
  studentId: string;
  event: AttendanceEvent;
  at?: string | Date;
  lat?: number | null;
  lng?: number | null;
  stopId?: string | null;
}

@Injectable()
export class BoardingService {
  constructor(
    @Inject(STUDENTS_STORE) private readonly store: StudentsStore,
    private readonly tripNotifications: TripNotificationsService,
  ) {}

  async roster(tripId: string, actor: AuthenticatedUser) {
    const trip = await this.loadTrip(tripId, actor);
    return this.rosterForTrip(trip, actor);
  }

  async rosterForTrip(trip: StudentsTrip, actor: AuthenticatedUser) {
    const base = await this.rosterForRoute(trip.routeId, actor, {
      direction: trip.route?.direction ?? 'PICKUP',
      vehicleId: trip.vehicleId,
    });
    const marks = await this.store.listAttendanceEvents(trip.id);
    const byStudent = new Map<string, AttendanceEvent[]>();
    for (const row of marks) {
      const list = byStudent.get(row.studentId) ?? [];
      list.push(row.event);
      byStudent.set(row.studentId, list);
    }
    return {
      ...base,
      tripId: trip.id,
      stops: base.stops.map((group) => ({
        ...group,
        students: group.students.map((student) => ({
          ...student,
          attendance: attendanceStateFromEvents(byStudent.get(student.id) ?? []),
          onLeave: false,
        })),
      })),
    };
  }

  async rosterForRoute(
    routeId: string,
    actor: AuthenticatedUser,
    opts?: { direction?: 'PICKUP' | 'DROP'; vehicleId?: string | null },
  ) {
    const direction = opts?.direction ?? 'PICKUP';
    const stops = await this.store.listRouteStops(routeId);
    const assignments = await this.store.listActiveAssignmentsOnRoute(routeId, direction);
    const studentIds = [...new Set(assignments.map((row) => row.studentId))];
    const students = studentIds.length ? await this.store.listActiveStudentsByIds(studentIds) : [];
    const byId = new Map(students.filter((row) => row.organizationId === actor.organizationId).map((row) => [row.id, row]));

    const groups = stops.map((stop) => {
      const assigned = assignments.filter((row) => {
        const stopId = direction === 'DROP' ? row.dropStopId : row.pickupStopId;
        return stopId === stop.stopId && byId.has(row.studentId);
      });
      return {
        stopId: stop.stopId,
        sequence: stop.sequence,
        name: stop.name,
        students: assigned.map((row) => {
          const student = byId.get(row.studentId)!;
          return {
            id: student.id,
            admissionNo: student.admissionNo,
            name: [student.firstName, student.lastName].filter(Boolean).join(' '),
            class: student.className,
            section: student.section,
            photoUrl: student.photoUrl,
          };
        }),
      };
    });

    const assignedCount = groups.reduce((sum, group) => sum + group.students.length, 0);
    const seatingCapacity = opts?.vehicleId ? await this.store.findVehicleSeating(opts.vehicleId) : null;
    return {
      routeId,
      assigned: assignedCount,
      seatingCapacity,
      overCapacity: seatingCapacity != null ? isOverCapacity(seatingCapacity, assignedCount) : false,
      warning:
        seatingCapacity != null && isOverCapacity(seatingCapacity, assignedCount)
          ? `Assigned students (${assignedCount}) exceed seating capacity (${seatingCapacity})`
          : null,
      stops: groups,
    };
  }

  async mark(tripId: string, dto: MarkBoardingDto, actor: AuthenticatedUser) {
    const result = await this.markMany(tripId, [dto], actor);
    const first = result.results[0];
    if (first?.status === 'rejected') {
      throw AppError.conflict(first.code ?? StudentErrorCodes.ATTENDANCE_INVALID_TRANSITION, first.reason);
    }
    return first;
  }

  async markMany(tripId: string, marks: AttendanceMarkInput[], actor: AuthenticatedUser) {
    const trip = await this.loadTrip(tripId, actor);
    if (!trip.startedAt) {
      throw AppError.conflict(TransportErrorCodes.TRIP_NOT_IN_PROGRESS, 'Attendance can only be marked after the trip starts');
    }

    const results: {
      studentId: string;
      event: AttendanceEvent;
      status: 'accepted' | 'skipped' | 'rejected';
      reason: string;
      code?: string;
    }[] = [];

    for (const mark of marks) {
      const at = mark.at ? new Date(mark.at) : new Date();
      if (Number.isNaN(at.getTime())) {
        results.push({ studentId: mark.studentId, event: mark.event, status: 'rejected', reason: 'Invalid timestamp' });
        continue;
      }
      if (!this.withinTripWindow(trip, at)) {
        results.push({
          studentId: mark.studentId,
          event: mark.event,
          status: 'rejected',
          reason: 'Mark is outside the trip window',
          code: TransportErrorCodes.TRIP_NOT_IN_PROGRESS,
        });
        continue;
      }

      const student = await this.store.findStudentInOrg(mark.studentId, actor.organizationId!);
      if (!student || student.status !== 'ACTIVE') {
        results.push({ studentId: mark.studentId, event: mark.event, status: 'rejected', reason: 'Student not found' });
        continue;
      }

      const existing = await this.store.listStudentAttendanceOnTrip(trip.id, mark.studentId);
      if (existing.some((row) => row.event === mark.event)) {
        results.push({ studentId: mark.studentId, event: mark.event, status: 'skipped', reason: 'Duplicate' });
        continue;
      }

      const current = attendanceStateFromEvents(existing.map((row) => row.event));
      try {
        assertValidAttendanceTransition(current, mark.event);
      } catch (error) {
        const body =
          error instanceof AppError
            ? (error.getResponse() as { code?: string; message?: string })
            : { message: error instanceof Error ? error.message : 'Invalid transition' };
        results.push({
          studentId: mark.studentId,
          event: mark.event,
          status: 'rejected',
          reason: body.message ?? 'Invalid transition',
          code: body.code,
        });
        continue;
      }

      try {
        await this.store.insertAttendanceMark({
          organizationId: trip.organizationId,
          tripId: trip.id,
          studentId: mark.studentId,
          stopId: mark.stopId ?? null,
          event: mark.event,
          markedAt: at,
          lat: mark.lat ?? null,
          lng: mark.lng ?? null,
          markedBy: actor.userId,
        });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === '23505') {
          results.push({ studentId: mark.studentId, event: mark.event, status: 'skipped', reason: 'Duplicate' });
          continue;
        }
        throw error;
      }

      results.push({ studentId: mark.studentId, event: mark.event, status: 'accepted', reason: 'Recorded' });
      if (mark.event === 'BOARDED' || mark.event === 'ALIGHTED') {
        const name = [student.firstName, student.lastName].filter(Boolean).join(' ');
        await this.tripNotifications
          .onAttendanceMarked({ trip: trip as never, studentName: name, event: mark.event, studentId: student.id })
          .catch(() => undefined);
      }
    }

    return {
      accepted: results.filter((row) => row.status === 'accepted').length,
      skipped: results.filter((row) => row.status === 'skipped').length,
      rejected: results.filter((row) => row.status === 'rejected').length,
      results,
    };
  }

  currentState(events: AttendanceEvent[]): AttendanceState {
    return attendanceStateFromEvents(events);
  }

  private withinTripWindow(trip: StudentsTrip, at: Date) {
    if (trip.startedAt && at.getTime() < trip.startedAt.getTime()) return false;
    const end = trip.endedAt ?? (trip.status === 'IN_PROGRESS' ? new Date() : trip.endedAt);
    if (end && at.getTime() > end.getTime() + 60_000) return false;
    if (trip.status !== 'IN_PROGRESS' && !trip.endedAt) return false;
    if (trip.status === 'CANCELLED' || trip.status === 'MISSED') return false;
    return true;
  }

  private async loadTrip(tripId: string, actor: AuthenticatedUser) {
    const trip = await this.store.findTripForBoarding(tripId);
    if (!trip || trip.organizationId !== actor.organizationId) {
      throw AppError.notFound(TransportErrorCodes.TRIP_NOT_FOUND, 'Trip not found');
    }
    assertCanViewTrip(actor, trip);
    return trip;
  }
}
