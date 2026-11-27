export const AUDIT_STORE = Symbol('AUDIT_STORE');

export type AuditLogRecord = {
  id: string;
  organizationId: string | null;
  actorUserId: string | null;
  actorPlatformUserId: string | null;
  impersonatedBy: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
};

export type AuditLogWrite = {
  organizationId: string | null;
  actorUserId: string | null;
  actorPlatformUserId: string | null;
  impersonatedBy: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
};

export type AuditLogListFilter = {
  organizationId?: string | null;
  entityType?: string;
  entityId?: string;
  actorUserId?: string;
  from?: Date;
  to?: Date;
  q?: string;
  page: number;
  limit: number;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface AuditStore {
  insertLog(input: AuditLogWrite): Promise<AuditLogRecord>;
  listLogs(filter: AuditLogListFilter): Promise<{ rows: AuditLogRecord[]; total: number }>;
}
