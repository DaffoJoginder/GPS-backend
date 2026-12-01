import type { Knex } from "knex";
import { Tables } from "../db/index.js";
import {
  sanitizeAuditData,
  type AuditEntry,
  type AuditLog,
} from "./audit-log.js";
import { currentAuditContext } from "./request-context.js";

/** Appends to audit_logs (insert only: a trigger refuses updates). */
export class AuditRepository implements AuditLog {
  constructor(private readonly db: Knex) {}

  async record(entry: AuditEntry): Promise<void> {
    const context = currentAuditContext();
    await this.db(Tables.AUDIT_LOGS).insert({
      organization_id: entry.orgId,
      actor_type: entry.actor.type,
      actor_id: entry.actor.id,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      data: JSON.stringify(sanitizeAuditData(entry.data ?? {})),
      ip: context.ip,
      user_agent: context.userAgent,
    });
  }
}
