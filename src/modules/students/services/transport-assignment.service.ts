import { Inject, Injectable, Logger } from '@nestjs/common';
import { StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { UpdateTransportAssignmentDto } from '../dto/update-transport-assignment.dto.js';
import {
  STUDENTS_STORE,
  type StudentsTransport,
  type StudentsStore,
} from '../persistence/students.store.js';
import { assertHasAlertRecipient } from '../utils/guardian.util.js';
import { assertRouteInSchool, assertStopOnRoute } from '../utils/transport-assignment.util.js';

@Injectable()
export class TransportAssignmentService {
  private readonly logger = new Logger(TransportAssignmentService.name);

  constructor(@Inject(STUDENTS_STORE) private readonly store: StudentsStore) {}

  async get(studentId: string, actor: AuthenticatedUser) {
    const student = await this.requireStudent(studentId, actor);
    const current = await this.store.findActiveTransport(student.id);
    return current ? this.toPublic(current) : { data: null };
  }

  async replace(studentId: string, dto: UpdateTransportAssignmentDto, actor: AuthenticatedUser) {
    const student = await this.requireStudent(studentId, actor);
    if (student.status === 'LEFT') {
      throw AppError.badRequest(StudentErrorCodes.STUDENT_LEFT, 'A student who has left cannot be assigned transport');
    }
    const links = await this.store.listGuardiansForStudent(student.id);
    assertHasAlertRecipient(links);

    const pickup = await this.loadRoute(dto.pickupRouteId, student.schoolId);
    const drop = await this.loadRoute(dto.dropRouteId, student.schoolId);
    const pickupStops = await this.store.listStopIdsOnRoute(pickup.id);
    const dropStops = await this.store.listStopIdsOnRoute(drop.id);
    assertStopOnRoute(pickupStops, dto.pickupStopId);
    assertStopOnRoute(dropStops, dto.dropStopId);

    await this.closeActive(student.id, dto.validFrom.slice(0, 10));
    const saved = await this.store.insertTransportAssignment({
      studentId: student.id,
      pickupRouteId: pickup.id,
      pickupStopId: dto.pickupStopId,
      dropRouteId: drop.id,
      dropStopId: dto.dropStopId,
      validFrom: dto.validFrom.slice(0, 10),
      validTo: dto.validTo ? dto.validTo.slice(0, 10) : null,
    });
    this.logger.log(`event student.transport_changed.v1 ${JSON.stringify({ studentId: student.id, assignmentId: saved.id })}`);
    return this.get(student.id, actor);
  }

  async closeActive(studentId: string, validTo = new Date().toISOString().slice(0, 10)) {
    await this.store.closeActiveAssignments(studentId, validTo);
  }

  toPublic(row: StudentsTransport) {
    return {
      id: row.id,
      pickupRouteId: row.pickupRouteId,
      pickupStopId: row.pickupStopId,
      dropRouteId: row.dropRouteId,
      dropStopId: row.dropStopId,
      pickupRouteCode: row.pickupRouteCode,
      pickupRouteName: row.pickupRouteName,
      pickupStopName: row.pickupStopName,
      dropRouteCode: row.dropRouteCode,
      dropRouteName: row.dropRouteName,
      dropStopName: row.dropStopName,
      validFrom: row.validFrom,
      validTo: row.validTo,
    };
  }

  private async loadRoute(id: string, schoolId: string) {
    const route = await this.store.findRouteById(id);
    if (!route) throw AppError.notFound(StudentErrorCodes.ROUTE_NOT_IN_SCHOOL, 'Route not found');
    assertRouteInSchool(route.schoolId, schoolId);
    return route;
  }

  private async requireStudent(studentId: string, actor: AuthenticatedUser) {
    const student = await this.store.findStudentById(studentId);
    if (!student || student.organizationId !== actor.organizationId) {
      throw AppError.notFound(StudentErrorCodes.STUDENT_NOT_FOUND, 'Student not found');
    }
    return student;
  }
}
