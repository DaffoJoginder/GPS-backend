import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type {
  Subscription,
  SubscriptionWithPlan,
} from "./subscription.model.js";

/**
 * Subscriptions are tenant rows (organization_id), so every method takes the
 * organisation; the platform reads across organisations only through the
 * explicitly named methods at the bottom.
 */
export class SubscriptionsRepository extends TenantRepository<Subscription> {
  constructor(db: Knex) {
    super(db, Tables.SUBSCRIPTIONS);
  }

  private withPlan(query: Knex.QueryBuilder): Knex.QueryBuilder {
    const t = this.table;
    return query
      .join(Tables.PLANS, `${Tables.PLANS}.id`, `${t}.plan_id`)
      .select(
        `${t}.*`,
        `${Tables.PLANS}.name as plan_name`,
        `${Tables.PLANS}.feature_keys as plan_feature_keys`,
        `${Tables.PLANS}.max_sites`,
        `${Tables.PLANS}.max_vehicles`,
        `${Tables.PLANS}.max_passengers`,
        `${Tables.PLANS}.max_users`,
      );
  }

  async current(orgId: string): Promise<SubscriptionWithPlan | undefined> {
    return (await this.withPlan(this.scoped(orgId))
      .whereNull(`${this.table}.ended_at`)
      .first()) as SubscriptionWithPlan | undefined;
  }

  async history(orgId: string): Promise<SubscriptionWithPlan[]> {
    return (await this.withPlan(this.scoped(orgId)).orderBy(
      `${this.table}.created_at`,
      "desc",
    )) as SubscriptionWithPlan[];
  }

  /** Ends the current subscription (if any); call in the transaction that inserts its successor. */
  async endCurrent(orgId: string): Promise<void> {
    await this.scoped(orgId)
      .whereNull("ended_at")
      .update({ ended_at: this.db.fn.now() });
  }

  // --- Platform-wide reads (no single organisation) ---

  /** Current plan name per organisation, for the organisations list. */
  async currentPlanNames(orgIds: string[]): Promise<Map<string, string>> {
    if (orgIds.length === 0) return new Map();
    const t = this.table;
    const rows = (await this.db(t)
      .join(Tables.PLANS, `${Tables.PLANS}.id`, `${t}.plan_id`)
      .whereIn(`${t}.organization_id`, orgIds)
      .whereNull(`${t}.ended_at`)
      .select(`${t}.organization_id`, `${Tables.PLANS}.name`)) as {
      organization_id: string;
      name: string;
    }[];
    return new Map(rows.map((r) => [r.organization_id, r.name]));
  }

  /** Organisations whose current subscription is on each plan. */
  async organizationCounts(planIds: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>(planIds.map((id) => [id, 0]));
    if (planIds.length === 0) return map;
    const rows = (await this.db(this.table)
      .whereIn("plan_id", planIds)
      .whereNull("ended_at")
      .groupBy("plan_id")
      .select("plan_id")
      .count({ count: "*" })) as { plan_id: string; count: string }[];
    for (const row of rows) map.set(row.plan_id, Number(row.count));
    return map;
  }

  async organizationsOnPlan(planId: string): Promise<string[]> {
    return (await this.db(this.table)
      .where({ plan_id: planId })
      .whereNull("ended_at")
      .pluck("organization_id")) as string[];
  }

  /** Current trials ending on or before `until` ('YYYY-MM-DD'), soonest first. */
  async trialsEndingBy(
    until: string,
    limit: number,
  ): Promise<{ organization_id: string; end_date: string }[]> {
    return (await this.db(this.table)
      .where({ kind: "TRIAL" })
      .whereNull("ended_at")
      .whereNotNull("end_date")
      .where("end_date", "<=", until)
      .orderBy("end_date", "asc")
      .limit(limit)
      .select("organization_id", "end_date")) as {
      organization_id: string;
      end_date: string;
    }[];
  }
}
