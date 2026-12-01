import {
  toListResult,
  HttpError,
  type ListQuery,
  type ListResult,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { PlatformRepos } from "../platform.repos.js";
import { toPlanView, type Plan, type PlanView } from "./plan.model.js";
import type { CreatePlanBody, UpdatePlanBody } from "./plan.validation.js";

/** Plan catalogue: limits and features that subscriptions point at. */
export class PlansService {
  constructor(private readonly repos: PlatformRepos) {}

  private async views(plans: Plan[]): Promise<PlanView[]> {
    const counts = await this.repos.subscriptions.organizationCounts(
      plans.map((p) => p.id),
    );
    return plans.map((plan) => toPlanView(plan, counts.get(plan.id) ?? 0));
  }

  private async load(id: string): Promise<Plan> {
    const plan = await this.repos.plans.findById(id);
    if (!plan) throw new HttpError(404, MessageKey.PLATFORM_PLAN_NOT_FOUND);
    return plan;
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const existing = await this.repos.plans.findByName(name);
    if (existing && existing.id !== exceptId) {
      throw new HttpError(409, MessageKey.PLATFORM_PLAN_NAME_TAKEN);
    }
  }

  async list(query: ListQuery): Promise<ListResult<PlanView>> {
    const active = query.filters.active?.[0];
    const { data, total } = await this.repos.plans.paginatePlans({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      industries: query.filters.industry,
      active: active === undefined ? undefined : active === "true",
    });
    return toListResult(
      await this.views(data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(id: string): Promise<PlanView> {
    const [view] = await this.views([await this.load(id)]);
    return view;
  }

  async create(body: CreatePlanBody): Promise<PlanView> {
    await this.assertNameFree(body.name);
    const plan = await this.repos.plans.insert({
      name: body.name,
      industry: body.industry,
      max_sites: body.limits.sites,
      max_vehicles: body.limits.vehicles,
      max_passengers: body.limits.passengers,
      max_users: body.limits.users,
      sms_credits: body.smsCredits,
      retention_days: body.retentionDays,
      feature_keys: body.featureKeys,
      is_active: body.isActive,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return this.detail(plan.id);
  }

  /**
   * Lowering a user or site limit below what an organisation on the plan
   * already uses is refused (409 with the metric), so no tenant is silently
   * pushed over its plan.
   */
  async update(id: string, body: UpdatePlanBody): Promise<PlanView> {
    const plan = await this.load(id);
    if (body.name !== undefined && body.name !== plan.name) {
      await this.assertNameFree(body.name, plan.id);
    }
    const limits = { ...body.limits };
    await this.assertFitsUsage(plan, limits);
    if (body.industry !== undefined && body.industry !== null) {
      await this.assertIndustryFits(plan, body.industry);
    }
    await this.repos.plans.update(plan.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.industry !== undefined ? { industry: body.industry } : {}),
      ...(limits.sites !== undefined ? { max_sites: limits.sites } : {}),
      ...(limits.vehicles !== undefined
        ? { max_vehicles: limits.vehicles }
        : {}),
      ...(limits.passengers !== undefined
        ? { max_passengers: limits.passengers }
        : {}),
      ...(limits.users !== undefined ? { max_users: limits.users } : {}),
      ...(body.smsCredits !== undefined
        ? { sms_credits: body.smsCredits }
        : {}),
      ...(body.retentionDays !== undefined
        ? { retention_days: body.retentionDays }
        : {}),
      ...(body.featureKeys !== undefined
        ? { feature_keys: body.featureKeys }
        : {}),
      ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
      updated_at: new Date(),
    });
    return this.detail(plan.id);
  }

  private async assertFitsUsage(
    plan: Plan,
    limits: {
      users?: number | null;
      sites?: number | null;
      vehicles?: number | null;
      passengers?: number | null;
    },
  ): Promise<void> {
    const checks: ["users" | "sites" | "vehicles" | "passengers", number][] =
      [];
    for (const metric of [
      "users",
      "sites",
      "vehicles",
      "passengers",
    ] as const) {
      const limit = limits[metric];
      if (limit !== undefined && limit !== null) checks.push([metric, limit]);
    }
    if (checks.length === 0) return;
    const orgIds = await this.repos.subscriptions.organizationsOnPlan(plan.id);
    const usage = await this.repos.orgs.usageFor(orgIds);
    for (const [metric, limit] of checks) {
      const over = [...usage.values()].filter((u) => u[metric] > limit);
      if (over.length > 0) {
        throw new HttpError(409, MessageKey.PLATFORM_PLAN_LIMIT_BELOW_USAGE, {
          metric,
          limit,
          organizations: over.length,
        });
      }
    }
  }

  private async assertIndustryFits(plan: Plan, industry: string) {
    const orgIds = await this.repos.subscriptions.organizationsOnPlan(plan.id);
    const orgs = await this.repos.orgs.findByIds(orgIds);
    if (orgs.some((org) => org.industry !== industry)) {
      throw new HttpError(409, MessageKey.PLATFORM_PLAN_INDUSTRY_MISMATCH);
    }
  }
}
