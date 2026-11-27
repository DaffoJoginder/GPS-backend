import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, ILike, Repository } from 'typeorm';
import { AuditLogEntity } from '../../../../database/entities/audit-log.entity.js';
import type { AuditLogListFilter, AuditLogRecord, AuditLogWrite, AuditStore } from './audit.store.js';

@Injectable()
export class TypeOrmAuditStore implements AuditStore {
  constructor(@InjectRepository(AuditLogEntity) private readonly logs: Repository<AuditLogEntity>) {}

  async insertLog(input: AuditLogWrite): Promise<AuditLogRecord> {
    const row = await this.logs.save(this.logs.create(input));
    return this.toRecord(row);
  }

  async listLogs(filter: AuditLogListFilter): Promise<{ rows: AuditLogRecord[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (filter.organizationId !== undefined) where.organizationId = filter.organizationId;
    if (filter.entityType) where.entityType = filter.entityType;
    if (filter.entityId) where.entityId = filter.entityId;
    if (filter.actorUserId) where.actorUserId = filter.actorUserId;
    if (filter.from && filter.to) {
      where.createdAt = Between(filter.from, filter.to);
    }

    const [rows, total] = await this.logs.findAndCount({
      where: filter.q
        ? [{ ...where, action: ILike(`%${filter.q}%`) }, { ...where, entityType: ILike(`%${filter.q}%`) }]
        : where,
      order: { createdAt: 'DESC' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    });
    return { rows: rows.map((row) => this.toRecord(row)), total };
  }

  private toRecord(row: AuditLogEntity): AuditLogRecord {
    return {
      id: row.id,
      organizationId: row.organizationId,
      actorUserId: row.actorUserId,
      actorPlatformUserId: row.actorPlatformUserId,
      impersonatedBy: row.impersonatedBy,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      before: row.before,
      after: row.after,
      ip: row.ip,
      userAgent: row.userAgent,
      createdAt: row.createdAt,
    };
  }
}
