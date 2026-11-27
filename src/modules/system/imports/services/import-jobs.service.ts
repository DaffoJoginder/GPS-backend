import { Inject, Injectable } from '@nestjs/common';
import { RbacErrorCodes } from '../../../../common/constants/error-codes.js';
import { paginate } from '../../../../common/dto/pagination.dto.js';
import { AppError } from '../../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../../common/types/authenticated-user.js';
import type { ListImportJobsDto } from '../dto/list-import-jobs.dto.js';
import { resolveImportTemplate } from '../utils/import-templates.util.js';
import { IMPORTS_STORE, type ImportsStore } from '../persistence/imports.store.js';

@Injectable()
export class ImportJobsService {
  constructor(@Inject(IMPORTS_STORE) private readonly store: ImportsStore) {}

  async list(query: ListImportJobsDto, actor: AuthenticatedUser) {
    if (!actor.organizationId) throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    const { rows, total } = await this.store.listJobs(actor.organizationId, query.jobType, query.page, query.limit);
    return paginate(
      rows.map((row) => ({
        id: row.id,
        jobType: row.jobType,
        status: row.status,
        progress: row.progress,
        totalRows: row.totalRows,
        committed: row.committed,
        failed: row.failed,
        createdAt: row.createdAt.toISOString(),
        completedAt: row.completedAt?.toISOString() ?? null,
      })),
      total,
      query,
    );
  }

  template(type: string) {
    return resolveImportTemplate(type);
  }
}
