import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { AlertRuleRow } from "../alert.model.js";
import type { AlertType } from "../alert-types.js";

const T = Tables.ALERT_RULES;

export class AlertRulesRepository extends TenantRepository<AlertRuleRow> {
  constructor(db: Knex) {
    super(db, Tables.ALERT_RULES);
  }

  /** The org-wide rule and the site's rule for a type (at most two rows). */
  async forType(
    orgId: string,
    type: AlertType,
    siteId: string | null,
  ): Promise<AlertRuleRow[]> {
    return (await this.scoped(orgId)
      .where({ type })
      .where((q) => {
        q.whereNull("site_id");
        if (siteId) q.orWhere("site_id", siteId);
      })) as AlertRuleRow[];
  }

  /** Org-wide rules plus the rules of the given sites (null = every site). */
  async list(
    orgId: string,
    siteIds: string[] | null,
  ): Promise<(AlertRuleRow & { site_name: string | null })[]> {
    const q = this.scoped(orgId)
      .leftJoin(`${Tables.SITES} as s`, "s.id", `${T}.site_id`)
      .select(`${T}.*`, "s.name as site_name")
      .orderByRaw(`${T}.site_id IS NOT NULL, s.name, ${T}.type`);
    if (siteIds) {
      q.where((w) =>
        w.whereNull(`${T}.site_id`).orWhereIn(`${T}.site_id`, siteIds),
      );
    }
    return (await q) as (AlertRuleRow & { site_name: string | null })[];
  }

  async withSiteName(
    orgId: string,
    id: string,
  ): Promise<(AlertRuleRow & { site_name: string | null }) | undefined> {
    return (await this.scoped(orgId)
      .leftJoin(`${Tables.SITES} as s`, "s.id", `${T}.site_id`)
      .where(`${T}.id`, id)
      .first(`${T}.*`, "s.name as site_name")) as
      (AlertRuleRow & { site_name: string | null }) | undefined;
  }
}
