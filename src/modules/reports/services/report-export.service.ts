import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import type { Response } from 'express';
import { ReportErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { requireOrg } from '../../dashboard/utils/scope-schools.util.js';
import { REPORT_CATALOG } from '../catalog.js';
import type { ExportReportDto } from '../dto/export-report.dto.js';
import { ReportExportJob } from '../jobs/report-export.job.js';
import { REPORTS_STORE, type ReportsExportJob, type ReportsStore } from '../persistence/reports.store.js';
import { ReportsService } from './reports.service.js';

@Injectable()
export class ReportExportService {
  constructor(
    @Inject(REPORTS_STORE) private readonly store: ReportsStore,
    private readonly reports: ReportsService,
    private readonly runner: ReportExportJob,
  ) {}

  async start(reportCode: string, dto: ExportReportDto, actor: AuthenticatedUser) {
    requireOrg(actor);
    const report = REPORT_CATALOG.find((row) => row.code === reportCode);
    if (!report) throw AppError.notFound(ReportErrorCodes.REPORT_NOT_FOUND, 'Unknown report');
    if (report.phase !== 'MVP') throw new NotImplementedException(reportCode);
    const job = await this.store.createExportJob({
      organizationId: actor.organizationId!,
      schoolId: dto.schoolId ?? null,
      userId: actor.userId,
      reportCode,
      format: dto.format,
      filters: {
        from: dto.from ?? '',
        to: dto.to ?? '',
        schoolId: dto.schoolId ?? '',
        routeId: dto.routeId ?? '',
        vehicleId: dto.vehicleId ?? '',
        driverId: dto.driverId ?? '',
        type: dto.type ?? '',
        status: dto.status ?? '',
      },
    });
    setImmediate(() => {
      void this.runner.run(job.id, this.reports, actor);
    });
    return this.toPublic(job);
  }

  async list(actor: AuthenticatedUser) {
    const rows = await this.store.listExportJobs(requireOrg(actor), actor.userId);
    return { data: rows.map((row) => this.toPublic(row)) };
  }

  async status(id: string, actor: AuthenticatedUser) {
    const job = await this.store.findExportJobInOrg(id, requireOrg(actor));
    if (!job) throw AppError.notFound(ReportErrorCodes.EXPORT_JOB_NOT_FOUND, 'Export job not found');
    if (actor.scope === 'SCHOOL' && job.userId !== actor.userId && job.schoolId && !actor.schoolIds.includes(job.schoolId)) {
      throw AppError.notFound(ReportErrorCodes.EXPORT_JOB_NOT_FOUND, 'Export job not found');
    }
    return this.toPublic(job);
  }

  async download(id: string, token: string | undefined, res: Response) {
    const job = await this.store.findExportJobById(id);
    if (!job || !job.downloadToken || job.downloadToken !== token) {
      throw AppError.notFound(ReportErrorCodes.EXPORT_JOB_NOT_FOUND, 'Export job not found');
    }
    if (job.status !== 'COMPLETED' || !job.filePath) {
      throw AppError.conflict(ReportErrorCodes.EXPORT_NOT_READY, 'Export is not ready');
    }
    if (!job.downloadExpiresAt || job.downloadExpiresAt.getTime() < Date.now()) {
      throw AppError.notFound(ReportErrorCodes.EXPORT_JOB_NOT_FOUND, 'Download link has expired');
    }
    await stat(job.filePath);
    const filename = `${job.reportCode}-${job.id}.${job.format === 'pdf' ? 'pdf' : 'csv'}`;
    res.setHeader('Content-Type', job.format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    createReadStream(job.filePath).pipe(res);
  }

  private toPublic(job: ReportsExportJob) {
    const ready = job.status === 'COMPLETED' && Boolean(job.downloadToken);
    return {
      id: job.id,
      reportCode: job.reportCode,
      format: job.format,
      status: job.status,
      totalRows: job.totalRows,
      error: job.error,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt?.toISOString() ?? null,
      downloadExpiresAt: job.downloadExpiresAt?.toISOString() ?? null,
      downloadUrl:
        ready && job.downloadToken
          ? `/api/v1/reports/exports/${job.id}/download?token=${job.downloadToken}`
          : null,
    };
  }
}
