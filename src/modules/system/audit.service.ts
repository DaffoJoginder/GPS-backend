import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from "../../core/audit/index.js";
import {
  getActorOrgId,
  grantFor,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError, toListResult } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { addDays, wallTimeToInstant } from "../transport/index.js";
import { z } from "zod";
import type { AuditLogRow, AuditLogsRepository } from "./repository/index.js";

const date = z.iso.date();

export const auditQuerySchema = z.object({
  action: z
    .string()
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(AUDIT_ACTIONS)))
    .optional(),
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  entityId: z.string().max(100).optional(),
  actorId: z.uuid().optional(),
  organizationId: z.uuid().optional(),
  from: date.optional(),
  to: date.optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export interface AuditEntryView {
  id: string;
  organizationId: string | null;
  organizationName: string | null;
  actor: { type: string; id: string | null; name: string | null };
  action: string;
  entityType: string;
  entityId: string | null;
  data: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

function toView(row: AuditLogRow, platform: boolean): AuditEntryView {
  return {
    id: row.id,
    organizationId: row.organization_id,
    organizationName: platform ? row.organization_name : null,
    actor: { type: row.actor_type, id: row.actor_id, name: row.actor_name },
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    data: row.data,
    ip: row.ip,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** The audit log for tenant administrators (own organisation) and platform staff (all). */
export class AuditService {
  constructor(private readonly repo: AuditLogsRepository) {}

  /** Entries have no site, so only org-wide audit.view holders read them. */
  async tenantList(
    actor: Actor,
    query: AuditQuery,
    page: number,
    pageSize: number,
  ) {
    const orgId = getActorOrgId(actor);
    if (grantFor(actor, "audit.view").scope !== "ORG") {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    const tz = await this.repo.timezone(orgId);
    const { data, total } = await this.repo.list(
      { ...this.filters(query, tz), orgId, platformNames: false },
      page,
      pageSize,
    );
    return toListResult(
      data.map((row) => toView(row, false)),
      total,
      page,
      pageSize,
    );
  }

  async platformList(query: AuditQuery, page: number, pageSize: number) {
    const { data, total } = await this.repo.list(
      {
        ...this.filters(query, "UTC"),
        orgId: query.organizationId,
        platformNames: true,
      },
      page,
      pageSize,
    );
    return toListResult(
      data.map((row) => toView(row, true)),
      total,
      page,
      pageSize,
    );
  }

  private filters(query: AuditQuery, tz: string) {
    if (query.from && query.to && query.to < query.from) {
      throw new HttpError(400, MessageKey.AUDIT_INVALID_REQUEST);
    }
    return {
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      from: query.from ? wallTimeToInstant(query.from, "00:00", tz) : undefined,
      to: query.to
        ? wallTimeToInstant(addDays(query.to, 1), "00:00", tz)
        : undefined,
    };
  }
}
