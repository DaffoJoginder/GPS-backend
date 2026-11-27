import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ImportJobEntity } from '../../../../database/entities/import-job.entity.js';
import type { ImportsJobRecord, ImportsStore } from './imports.store.js';

@Injectable()
export class TypeOrmImportsStore implements ImportsStore {
  constructor(@InjectRepository(ImportJobEntity) private readonly jobs: Repository<ImportJobEntity>) {}

  async listJobs(
    organizationId: string,
    jobType: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ rows: ImportsJobRecord[]; total: number }> {
    const [rows, total] = await this.jobs.findAndCount({
      where: {
        organizationId,
        ...(jobType ? { jobType: jobType as ImportJobEntity['jobType'] } : {}),
      },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return {
      rows: rows.map((row) => ({
        id: row.id,
        jobType: row.jobType,
        status: row.status,
        progress: row.progress,
        totalRows: row.totalRows,
        committed: row.committed,
        failed: row.failed,
        createdAt: row.createdAt,
        completedAt: row.completedAt,
      })),
      total,
    };
  }
}
