import { Inject, Injectable, Logger } from '@nestjs/common';
import { CommonErrorCodes, RbacErrorCodes, SchoolErrorCodes, StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import type { CreateStudentDto } from '../dto/create-student.dto.js';
import type { ListStudentsDto } from '../dto/list-students.dto.js';
import type { UpdateStudentDto } from '../dto/update-student.dto.js';
import {
  STUDENTS_STORE,
  type StudentsStudent,
  type StudentsStore,
} from '../persistence/students.store.js';
import { assertCanViewStudent, hasStudentView } from '../utils/student-access.util.js';
import { TransportAssignmentService } from './transport-assignment.service.js';

@Injectable()
export class StudentsService {
  private readonly logger = new Logger(StudentsService.name);

  constructor(
    @Inject(STUDENTS_STORE) private readonly store: StudentsStore,
    private readonly transport: TransportAssignmentService,
  ) {}

  async list(query: ListStudentsDto, actor: AuthenticatedUser) {
    const orgId = this.requireOrg(actor);
    const { field, direction } = parseSort(query.sort, ['firstName', 'admissionNo', 'className', 'createdAt'], 'firstName');

    let guardianStudentIds: string[] | undefined;
    if (hasStudentView(actor)) {
      if (actor.scope === 'SCHOOL' && !actor.schoolIds.length) return paginate([], 0, query);
    } else {
      guardianStudentIds = await this.store.listGuardianStudentIds(actor.userId);
      if (!guardianStudentIds.length) return paginate([], 0, query);
    }

    const siteId = query.schoolId ?? query.siteId;
    if (hasStudentView(actor) && siteId) assertSchoolAccessible(actor, siteId);

    const { rows, total } = await this.store.listStudents({
      organizationId: orgId,
      schoolIds: hasStudentView(actor) && actor.scope === 'SCHOOL' && !siteId ? actor.schoolIds : undefined,
      schoolId: hasStudentView(actor) ? siteId : undefined,
      guardianStudentIds,
      activeOnly: !hasStudentView(actor),
      status: query.status,
      className: query.class,
      search: query.q,
      routeId: query.routeId,
      stopId: query.stopId,
      sortField: field as 'firstName' | 'admissionNo' | 'className' | 'createdAt',
      sortDirection: direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const extras = await this.loadExtras(rows.map((row) => row.id));
    return paginate(rows.map((row) => this.toListItem(row, extras.get(row.id))), total, query);
  }

  async detail(id: string, actor: AuthenticatedUser) {
    const student = await this.loadVisible(id, actor);
    this.logger.log(`event student.accessed.v1 ${JSON.stringify({ studentId: student.id, actorId: actor.userId })}`);
    const extras = await this.loadExtras([student.id]);
    const extra = extras.get(student.id);
    return {
      ...this.toListItem(student, extra),
      photoUrl: student.photoUrl,
      guardians: extra?.guardians ?? [],
      transport: extra?.transport ?? null,
    };
  }

  async create(dto: CreateStudentDto, actor: AuthenticatedUser) {
    this.assertManage(actor);
    const orgId = this.requireOrg(actor);
    const schoolId = dto.schoolId ?? dto.siteId;
    if (!schoolId) {
      throw AppError.badRequest(CommonErrorCodes.BAD_REQUEST, 'siteId is required');
    }
    assertSchoolAccessible(actor, schoolId);
    const school = await this.store.findSchoolInOrg(schoolId, orgId);
    if (!school) throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');
    await this.assertWithinPlan(orgId);

    const schoolModule = (actor.enabledModules ?? []).includes('school');
    const admissionNo = (dto.admissionNo?.trim() || (schoolModule ? '' : `P-${Date.now().toString(36).toUpperCase()}`));
    if (!admissionNo) {
      throw AppError.badRequest(CommonErrorCodes.BAD_REQUEST, 'Admission number is required');
    }
    const className = schoolModule ? (dto.class?.trim() || '') : (dto.class?.trim() || '');
    if (schoolModule && !className) {
      throw AppError.badRequest(CommonErrorCodes.BAD_REQUEST, 'Class is required');
    }

    const taken = await this.store.findStudentByAdmission(schoolId, admissionNo);
    if (taken) {
      throw AppError.conflict(StudentErrorCodes.ADMISSION_NUMBER_TAKEN, 'Admission number already exists at this school');
    }

    const student = await this.store.insertStudent({
      organizationId: orgId,
      schoolId,
      admissionNo,
      firstName: dto.firstName.trim(),
      lastName: dto.lastName?.trim() || null,
      className,
      section: dto.section?.trim() || null,
      photoUrl: dto.photoUrl ?? null,
      status: dto.status ?? 'ACTIVE',
    });
    await this.store.upsertSchoolProfile(student);
    await this.store.syncSchoolStudentCount(schoolId);
    this.logger.log(`event student.created.v1 ${JSON.stringify({ studentId: student.id })}`);
    return this.detail(student.id, actor);
  }

  async update(id: string, dto: UpdateStudentDto, actor: AuthenticatedUser) {
    this.assertManage(actor);
    const student = await this.loadVisible(id, actor);
    if (dto.status !== undefined && dto.status !== student.status && dto.status === 'LEFT') {
      await this.transport.closeActive(student.id);
    }
    const saved = await this.store.updateStudent(student.id, {
      ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
      ...(dto.lastName !== undefined ? { lastName: dto.lastName?.trim() || null } : {}),
      ...(dto.class !== undefined ? { className: dto.class.trim() } : {}),
      ...(dto.section !== undefined ? { section: dto.section?.trim() || null } : {}),
      ...(dto.photoUrl !== undefined ? { photoUrl: dto.photoUrl ?? null } : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
    });
    await this.store.upsertSchoolProfile(saved);
    await this.store.syncSchoolStudentCount(saved.schoolId);
    return this.detail(saved.id, actor);
  }

  async remove(id: string, actor: AuthenticatedUser) {
    this.assertManage(actor);
    const student = await this.loadVisible(id, actor);
    await this.store.updateStudent(student.id, { status: 'LEFT' });
    await this.transport.closeActive(student.id);
    await this.store.syncSchoolStudentCount(student.schoolId);
  }

  async loadVisible(id: string, actor: AuthenticatedUser) {
    const student = await this.store.findStudentById(id);
    if (!student || student.organizationId !== actor.organizationId) {
      throw AppError.notFound(StudentErrorCodes.STUDENT_NOT_FOUND, 'Student not found');
    }
    const guardianUserIds = await this.store.listGuardianUserIds(student.id);
    assertCanViewStudent(actor, student, guardianUserIds);
    return student;
  }

  async syncSchoolCount(schoolId: string) {
    await this.store.syncSchoolStudentCount(schoolId);
  }

  toListItem(
    student: StudentsStudent,
    extra?: {
      guardians: { id: string; name: string; phone: string | null; relation: string; isPrimary: boolean; receivesAlerts: boolean }[];
      transport: { pickupRouteCode?: string; pickupStopName?: string; dropRouteCode?: string; dropStopName?: string } | null;
    },
  ) {
    return {
      id: student.id,
      schoolId: student.schoolId,
      admissionNo: student.admissionNo,
      firstName: student.firstName,
      lastName: student.lastName,
      name: [student.firstName, student.lastName].filter(Boolean).join(' '),
      class: student.className,
      section: student.section,
      photoUrl: student.photoUrl,
      status: student.status,
      pickupRouteCode: extra?.transport?.pickupRouteCode ?? null,
      pickupStopName: extra?.transport?.pickupStopName ?? null,
      dropRouteCode: extra?.transport?.dropRouteCode ?? null,
      dropStopName: extra?.transport?.dropStopName ?? null,
      primaryGuardian: extra?.guardians.find((row) => row.isPrimary) ?? extra?.guardians[0] ?? null,
    };
  }

  private async loadExtras(studentIds: string[]) {
    const map = new Map<
      string,
      {
        guardians: { id: string; name: string; phone: string | null; relation: string; isPrimary: boolean; receivesAlerts: boolean }[];
        transport: {
          pickupRouteCode?: string;
          pickupStopName?: string;
          dropRouteCode?: string;
          dropStopName?: string;
        } | null;
      }
    >();
    for (const id of studentIds) map.set(id, { guardians: [], transport: null });
    if (!studentIds.length) return map;

    const links = await this.store.listGuardianExtras(studentIds);
    for (const row of links) {
      map.get(row.studentId)?.guardians.push({
        id: row.userId,
        name: row.user?.name ?? '',
        phone: row.user?.phone ?? null,
        relation: row.relation,
        isPrimary: row.isPrimary,
        receivesAlerts: row.receivesAlerts,
      });
    }

    const assignments = await this.store.listActiveTransportExtras(studentIds);
    for (const row of assignments) {
      const slot = map.get(row.studentId);
      if (!slot) continue;
      slot.transport = {
        pickupRouteCode: row.pickupRouteCode,
        pickupStopName: row.pickupStopName,
        dropRouteCode: row.dropRouteCode,
        dropStopName: row.dropStopName,
      };
    }
    return map;
  }

  private async assertWithinPlan(organizationId: string) {
    const current = await this.store.countActiveStudentsInOrg(organizationId);
    const limit = (await this.store.findStudentPlanLimit(organizationId)) ?? Number.MAX_SAFE_INTEGER;
    if (current >= limit) {
      throw AppError.forbidden(
        StudentErrorCodes.STUDENT_LIMIT_REACHED,
        `This organization's plan allows up to ${limit} riders. Upgrade your plan to add more.`,
        { limit, current },
      );
    }
  }

  private assertManage(actor: AuthenticatedUser) {
    if (!actor.permissions.includes(TenantPermissions.STUDENT_MANAGE)) {
      throw AppError.forbidden(CommonErrorCodes.PERMISSION_DENIED, 'You cannot manage students');
    }
  }

  private requireOrg(actor: AuthenticatedUser): string {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    return actor.organizationId;
  }
}
