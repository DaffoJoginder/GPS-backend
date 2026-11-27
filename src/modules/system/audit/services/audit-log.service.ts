import { Inject, Injectable } from '@nestjs/common';
import { paginate } from '../../../../common/dto/pagination.dto.js';
import type { AuthenticatedUser } from '../../../../common/types/authenticated-user.js';
import { OutboxService } from '../../outbox/services/outbox.service.js';
import type { ListAuditLogsDto } from '../dto/list-audit-logs.dto.js';
import { sanitizeAuditPayload } from '../utils/audit-sanitize.util.js';
import { AUDIT_STORE, type AuditStore } from '../persistence/audit.store.js';

export interface AuditWrite {
  organizationId?: string | null;
  actorUserId?: string | null;
  actorPlatformUserId?: string | null;
  impersonatedBy?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditLogService {
  constructor(
    @Inject(AUDIT_STORE) private readonly store: AuditStore,
    private readonly outbox: OutboxService,
  ) {}

  async write(input: AuditWrite) {
    const row = await this.store.insertLog({
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      actorPlatformUserId: input.actorPlatformUserId ?? null,
      impersonatedBy: input.impersonatedBy ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      before: sanitizeAuditPayload(input.before),
      after: sanitizeAuditPayload(input.after),
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
    await this.outbox.enqueue({
      organizationId: row.organizationId,
      name: 'audit.written.v1',
      payload: { id: row.id, action: row.action, entityType: row.entityType, entityId: row.entityId },
    });
    return row;
  }

  async list(query: ListAuditLogsDto, actor: AuthenticatedUser) {
    const { rows, total } = await this.store.listLogs({
      organizationId: !actor.isPlatform ? actor.organizationId ?? null : query.organizationId,
      entityType: query.entityType,
      entityId: query.entityId,
      actorUserId: query.actor,
      from: query.from && query.to ? new Date(query.from) : undefined,
      to: query.from && query.to ? new Date(`${query.to}T23:59:59.999Z`) : undefined,
      q: query.q,
      page: query.page,
      limit: query.limit,
    });
    return paginate(
      rows.map((row) => ({
        id: row.id,
        organizationId: row.organizationId,
        actorUserId: row.actorUserId,
        actorPlatformUserId: row.actorPlatformUserId,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        before: row.before,
        after: row.after,
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      query,
    );
  }
}
