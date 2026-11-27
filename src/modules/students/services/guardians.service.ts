import { Inject, Injectable, Logger } from '@nestjs/common';
import { StudentErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { LinkGuardianDto } from '../dto/link-guardian.dto.js';
import {
  STUDENTS_STORE,
  type StudentsGuardianLink,
  type StudentsStore,
} from '../persistence/students.store.js';
import { assertHasAlertRecipient } from '../utils/guardian.util.js';
import { StudentsService } from './students.service.js';

const RELATIONS = ['FATHER', 'MOTHER', 'GUARDIAN', 'OTHER'] as const;

@Injectable()
export class GuardiansService {
  private readonly logger = new Logger(GuardiansService.name);

  constructor(
    @Inject(STUDENTS_STORE) private readonly store: StudentsStore,
    private readonly students: StudentsService,
  ) {}

  async list(studentId: string, actor: AuthenticatedUser) {
    await this.students.loadVisible(studentId, actor);
    const rows = await this.store.listGuardiansForStudent(studentId);
    return { data: rows.map((row) => this.toPublic(row)) };
  }

  async link(studentId: string, dto: LinkGuardianDto, actor: AuthenticatedUser) {
    const student = await this.students.loadVisible(studentId, actor);
    const orgId = student.organizationId;
    let user = await this.store.findUserByPhone(orgId, dto.phone);
    if (!user) {
      user = await this.store.insertParentUser({
        organizationId: orgId,
        name: dto.name.trim(),
        phone: dto.phone,
        permissions: [TenantPermissions.TRACKING_LIVE, TenantPermissions.TRACKING_LIVE_OWN],
      });
      this.logger.log(`event parent.created.v1 ${JSON.stringify({ userId: user.id, phone: dto.phone })}`);
    }

    let link = await this.store.findGuardianLink(studentId, user.id);
    const isPrimary = dto.isPrimary ?? link?.isPrimary ?? false;
    const receivesAlerts = dto.receivesAlerts ?? link?.receivesAlerts ?? true;
    if (isPrimary) await this.store.clearPrimaryGuardians(studentId);

    if (!link) {
      link = await this.store.insertGuardianLink({
        studentId,
        userId: user.id,
        relation: dto.relation,
        isPrimary,
        receivesAlerts,
      });
    } else {
      await this.store.updateGuardianLink(link.id, {
        relation: dto.relation,
        isPrimary,
        receivesAlerts,
      });
    }

    const all = await this.store.listGuardiansForStudent(studentId);
    if (await this.store.hasActiveTransport(studentId)) assertHasAlertRecipient(all);
    return this.toPublic((await this.store.findGuardianLinkWithUser(link.id))!);
  }

  async unlink(studentId: string, guardianId: string, actor: AuthenticatedUser) {
    await this.students.loadVisible(studentId, actor);
    const link = await this.store.findGuardianLink(studentId, guardianId);
    if (!link) throw AppError.notFound(StudentErrorCodes.STUDENT_NOT_FOUND, 'Guardian is not linked to this student');
    const remaining = (await this.store.listGuardiansForStudent(studentId)).filter((row) => row.userId !== guardianId);
    if (await this.store.hasActiveTransport(studentId)) assertHasAlertRecipient(remaining);
    await this.store.deleteGuardianLink(link.id);
  }

  normalizeRelation(value: string): (typeof RELATIONS)[number] {
    const upper = value.trim().toUpperCase();
    return (RELATIONS as readonly string[]).includes(upper) ? (upper as (typeof RELATIONS)[number]) : 'GUARDIAN';
  }

  toPublic(row: StudentsGuardianLink) {
    return {
      id: row.userId,
      name: row.user?.name ?? '',
      phone: row.user?.phone ?? null,
      relation: row.relation,
      isPrimary: row.isPrimary,
      receivesAlerts: row.receivesAlerts,
    };
  }
}
