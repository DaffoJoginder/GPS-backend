import { Inject, Injectable, Logger } from '@nestjs/common';
import { SchoolErrorCodes, StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { assertSchoolAccessible } from '../../access/utils/scope.util.js';
import {
  parseStudentImportCsv,
  type StudentImportParseResult,
  type StudentImportRow,
  type StudentImportRowError,
} from '../utils/student-import.util.js';
import {
  STUDENTS_STORE,
  type StudentsImportJob,
  type StudentsStore,
} from '../persistence/students.store.js';
import { GuardiansService } from './guardians.service.js';
import { StudentsService } from './students.service.js';
import { TransportAssignmentService } from './transport-assignment.service.js';

@Injectable()
export class StudentImportService {
  private readonly logger = new Logger(StudentImportService.name);

  constructor(
    @Inject(STUDENTS_STORE) private readonly store: StudentsStore,
    private readonly studentService: StudentsService,
    private readonly guardians: GuardiansService,
    private readonly transport: TransportAssignmentService,
  ) {}

  async startImport(csv: string, schoolId: string, actor: AuthenticatedUser) {
    if (!schoolId) throw AppError.badRequest(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'schoolId is required');
    assertSchoolAccessible(actor, schoolId);
    const school = await this.store.findSchoolInOrg(schoolId, actor.organizationId!);
    if (!school) throw AppError.notFound(SchoolErrorCodes.SCHOOL_NOT_FOUND, 'School not found');

    const preview = parseStudentImportCsv(csv);
    const errors: StudentImportRowError[] = [...preview.errors];
    let committed = 0;

    const job = await this.store.insertImportJob({
      organizationId: school.organizationId,
      schoolId: school.id,
      totalRows: preview.rows.length + preview.errors.length,
      failed: preview.errors.length,
    });

    for (const row of preview.rows) {
      try {
        await this.commitRow(row, school.id, actor);
        committed += 1;
      } catch (error) {
        errors.push({
          row: row.row,
          admissionNo: row.admissionNo,
          error: error instanceof Error ? error.message : 'Row failed',
        });
      }
    }

    const saved = await this.store.completeImportJob(job.id, {
      committed,
      failed: errors.length,
      errorCsv: this.toErrorCsv(errors),
    });
    await this.studentService.syncSchoolCount(school.id);
    this.logger.log(`event student.imported.v1 ${JSON.stringify({ jobId: saved.id, committed, failed: errors.length })}`);
    return this.toPublic(saved, preview);
  }

  async jobStatus(id: string, actor: AuthenticatedUser) {
    const job = await this.store.findImportJob(id, actor.organizationId);
    if (!job) throw AppError.notFound(StudentErrorCodes.IMPORT_JOB_NOT_FOUND, 'Import job not found');
    return this.toPublic(job);
  }

  private async commitRow(row: StudentImportRow, schoolId: string, actor: AuthenticatedUser) {
    const existing = await this.store.findStudentByAdmission(schoolId, row.admissionNo);
    if (existing) {
      throw AppError.conflict(StudentErrorCodes.ADMISSION_NUMBER_TAKEN, 'Admission number already exists at this school');
    }

    const created = await this.studentService.create(
      {
        admissionNo: row.admissionNo,
        firstName: row.firstName,
        lastName: row.lastName || undefined,
        class: row.class || '—',
        section: row.section || undefined,
        schoolId,
      },
      actor,
    );

    await this.guardians.link(
      created.id,
      {
        phone: row.guardianPhone,
        name: row.guardianName || 'Guardian',
        relation: this.guardians.normalizeRelation(row.relation),
        isPrimary: true,
        receivesAlerts: true,
      },
      actor,
    );

    if (row.pickupRouteCode && row.dropRouteCode && row.pickupStopName && row.dropStopName) {
      const pickup = await this.resolveRouteStop(schoolId, row.pickupRouteCode, row.pickupStopName);
      const drop = await this.resolveRouteStop(schoolId, row.dropRouteCode, row.dropStopName);
      await this.transport.replace(
        created.id,
        {
          pickupRouteId: pickup.routeId,
          pickupStopId: pickup.stopId,
          dropRouteId: drop.routeId,
          dropStopId: drop.stopId,
          validFrom: new Date().toISOString().slice(0, 10),
        },
        actor,
      );
    }
  }

  private async resolveRouteStop(schoolId: string, code: string, stopName: string) {
    const route = await this.store.findRouteByCode(schoolId, code);
    if (!route) throw AppError.badRequest(StudentErrorCodes.ROUTE_NOT_IN_SCHOOL, `Unknown route ${code}`);
    const match = await this.store.findRouteStopByName(route.id, stopName);
    if (!match) throw AppError.badRequest(StudentErrorCodes.STOP_NOT_ON_ROUTE, `Stop "${stopName}" is not on route ${code}`);
    return match;
  }

  private toErrorCsv(errors: StudentImportRowError[]): string {
    const lines = ['row,admission_no,error'];
    for (const row of errors) {
      const reason = (row.error ?? '').replaceAll('"', '""');
      lines.push(`${row.row ?? ''},${row.admissionNo ?? ''},"${reason}"`);
    }
    return lines.join('\n');
  }

  private toPublic(job: StudentsImportJob, preview?: StudentImportParseResult) {
    return {
      id: job.id,
      jobId: job.id,
      jobType: job.jobType,
      status: job.status,
      progress: job.progress,
      totalRows: job.totalRows,
      committed: job.committed,
      failed: job.failed,
      errorCsv: job.errorCsv,
      preview: preview ?? undefined,
    };
  }
}
