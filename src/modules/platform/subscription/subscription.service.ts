import { HttpError } from "../../../core/http/index.js";
import type { TransactionRunner } from "../../../core/repository/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { Organization } from "../../auth/index.js";
import type { PlatformRepos } from "../platform.repos.js";
import {
  toSubscriptionView,
  type SubscriptionView,
} from "./subscription.model.js";
import type { ChangeSubscriptionBody } from "./subscription.validation.js";

/** An organisation's subscription history and manual plan changes (no payments yet). */
export class SubscriptionsService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly transaction: TransactionRunner<PlatformRepos>,
  ) {}

  private async loadOrg(id: string): Promise<Organization> {
    const org = await this.repos.orgs.findById(id);
    if (!org) throw new HttpError(404, MessageKey.PLATFORM_ORG_NOT_FOUND);
    return org;
  }

  async history(orgId: string): Promise<SubscriptionView[]> {
    const org = await this.loadOrg(orgId);
    return (await this.repos.subscriptions.history(org.id)).map(
      toSubscriptionView,
    );
  }

  /**
   * Ends the current subscription and starts one on `planId`. Refused when
   * the organisation already uses more seats or sites than the plan allows.
   * A trial organisation becomes ACTIVE; a suspended one stays suspended
   * (reactivation is its own, explicit action).
   */
  async change(
    actorId: string,
    orgId: string,
    body: ChangeSubscriptionBody,
  ): Promise<SubscriptionView> {
    const org = await this.loadOrg(orgId);
    if (org.status === "CANCELLED") {
      throw new HttpError(409, MessageKey.PLATFORM_ORG_NOT_ACTIVE);
    }
    const plan = await this.repos.plans.findById(body.planId);
    if (!plan) throw new HttpError(404, MessageKey.PLATFORM_PLAN_NOT_FOUND);
    if (!plan.is_active) {
      throw new HttpError(409, MessageKey.PLATFORM_PLAN_INACTIVE);
    }
    if (plan.industry && plan.industry !== org.industry) {
      throw new HttpError(400, MessageKey.PLATFORM_PLAN_INDUSTRY_MISMATCH);
    }
    const usage = (await this.repos.orgs.usageFor([org.id])).get(org.id);
    for (const [metric, limit] of [
      ["users", plan.max_users],
      ["sites", plan.max_sites],
      ["vehicles", plan.max_vehicles],
      ["passengers", plan.max_passengers],
    ] as const) {
      const current = usage?.[metric] ?? 0;
      if (limit !== null && current > limit) {
        throw new HttpError(409, MessageKey.PLATFORM_PLAN_LIMIT_BELOW_USAGE, {
          metric,
          current,
          limit,
        });
      }
    }

    await this.transaction(async (repos) => {
      await repos.subscriptions.endCurrent(org.id);
      await repos.subscriptions.insert(org.id, {
        plan_id: plan.id,
        kind: "MANUAL",
        cycle: body.cycle,
        start_date: body.startDate,
        end_date: body.endDate ?? null,
        ended_at: null,
        created_by: actorId,
        created_at: new Date(),
      });
      if (org.status === "TRIAL") {
        await repos.orgs.transitionStatus(org.id, ["TRIAL"], "ACTIVE", null);
      }
      await repos.auth.audit.record({
        orgId: org.id,
        actor: { type: "PLATFORM_USER", id: actorId },
        action: "SUBSCRIPTION_CHANGED",
        entityType: "organization",
        entityId: org.id,
        data: {
          planId: plan.id,
          planName: plan.name,
          cycle: body.cycle,
          startDate: body.startDate,
          endDate: body.endDate ?? null,
        },
      });
    });
    const current = await this.repos.subscriptions.current(org.id);
    return toSubscriptionView(current!);
  }
}
