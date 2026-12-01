import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";

export interface AuditLogRow {
  id: string;
  organization_id: string | null;
  organization_name: string | null;
  actor_type: "USER" | "PLATFORM_USER" | "SYSTEM";
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  data: Record<string, unknown>;
  ip: string | null;
  created_at: Date;
}

export interface AuditFilters {
  /** Tenant reads: always their own organisation. Platform: optional. */
  orgId?: string;
  action?: string[];
  entityType?: string;
  entityId?: string;
  actorId?: string;
  from?: Date;
  to?: Date;
  /** Tenants don't see platform staff names. */
  platformNames: boolean;
}

const T = Tables.AUDIT_LOGS;

/** Reads the audit log (writes go through core/audit). */
export class AuditLogsRepository {
  constructor(private readonly db: Knex) {}

  async list(
    filters: AuditFilters,
    page: number,
    pageSize: number,
  ): Promise<{ data: AuditLogRow[]; total: number }> {
    const q = this.db(T);
    if (filters.orgId) q.where(`${T}.organization_id`, filters.orgId);
    if (filters.action?.length) q.whereIn(`${T}.action`, filters.action);
    if (filters.entityType) q.where(`${T}.entity_type`, filters.entityType);
    if (filters.entityId) q.where(`${T}.entity_id`, filters.entityId);
    if (filters.actorId) q.where(`${T}.actor_id`, filters.actorId);
    if (filters.from) q.where(`${T}.created_at`, ">=", filters.from);
    if (filters.to) q.where(`${T}.created_at`, "<", filters.to);
    const [{ count }] = (await q.clone().count({ count: "*" })) as {
      count: string;
    }[];
    const actorName = filters.platformNames
      ? "COALESCE(u.name, pu.name)"
      : "u.name";
    const data = (await q
      .leftJoin(`${Tables.USERS} as u`, (j) =>
        j
          .on("u.id", `${T}.actor_id`)
          .andOn(this.db.raw(`${T}.actor_type = 'USER'`)),
      )
      .leftJoin(`${Tables.PLATFORM_USERS} as pu`, (j) =>
        j
          .on("pu.id", `${T}.actor_id`)
          .andOn(this.db.raw(`${T}.actor_type = 'PLATFORM_USER'`)),
      )
      .leftJoin(`${Tables.ORGANIZATIONS} as o`, "o.id", `${T}.organization_id`)
      .select(
        `${T}.*`,
        "o.name as organization_name",
        this.db.raw(`${actorName} AS actor_name`),
      )
      .orderBy([
        { column: `${T}.created_at`, order: "desc" },
        { column: `${T}.id`, order: "desc" },
      ])
      .limit(pageSize)
      .offset((page - 1) * pageSize)) as AuditLogRow[];
    return { data, total: Number(count) };
  }

  async timezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }
}
