import { getConfig } from "../../../config.js";
import {
  MODULES_BY_INDUSTRY,
  effectiveModules,
} from "../../../core/authorization/index.js";
import { randomToken, sha256 } from "../../../core/crypto/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../../core/http/index.js";
import type { TransactionRunner } from "../../../core/repository/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { AuthNotifier, Organization } from "../../auth/index.js";
import { toPlanView } from "../plan/plan.model.js";
import type { PlatformRepos } from "../platform.repos.js";
import {
  toSubscriptionView,
  TRIAL_DAYS,
  utcDate,
} from "../subscription/subscription.model.js";
import {
  ORG_STATUS_TRANSITIONS,
  RESERVED_ORG_SLUGS,
  type OrgDetail,
  type OrgListItem,
  type OrgOption,
  type OrgUsage,
} from "./organization.model.js";
import type {
  CreateOrganizationBody,
  OrganizationOptionsQuery,
  OrganizationStatusBody,
  UpdateOrganizationBody,
} from "./organization.validation.js";

const NO_USAGE: OrgUsage = {
  users: 0,
  sites: 0,
  vehicles: 0,
  devices: 0,
  passengers: 0,
};

/**
 * Tenant lifecycle for platform staff: list, create (with a trial
 * subscription and an invited Org Admin), edit, and status changes.
 * Impersonation is not ported (the old endpoint was a stub).
 */
export class OrganizationsService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly transaction: TransactionRunner<PlatformRepos>,
    private readonly notifier: AuthNotifier,
  ) {}

  private toListItem(
    org: Organization,
    planName: string | null,
    usage: OrgUsage,
  ): OrgListItem {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      status: org.status,
      industry: org.industry,
      planName,
      usage,
      createdAt: org.created_at.toISOString(),
    };
  }

  async load(id: string): Promise<Organization> {
    const org = await this.repos.orgs.findById(id);
    if (!org) throw new HttpError(404, MessageKey.PLATFORM_ORG_NOT_FOUND);
    return org;
  }

  async list(query: ListQuery): Promise<ListResult<OrgListItem>> {
    const { data, total } = await this.repos.orgs.paginateOrgs({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      industries: query.filters.industry,
    });
    const ids = data.map((o) => o.id);
    const plans = await this.repos.subscriptions.currentPlanNames(ids);
    const usage = await this.repos.orgs.usageFor(ids);
    return toListResult(
      data.map((org) =>
        this.toListItem(
          org,
          plans.get(org.id) ?? null,
          usage.get(org.id) ?? NO_USAGE,
        ),
      ),
      total,
      query.page,
      query.pageSize,
    );
  }

  async options(query: OrganizationOptionsQuery): Promise<OrgOption[]> {
    return this.repos.orgs.options(query.search, query.limit);
  }

  async detail(id: string): Promise<OrgDetail> {
    const org = await this.load(id);
    const current = await this.repos.subscriptions.current(org.id);
    const plan = current
      ? await this.repos.plans.findById(current.plan_id)
      : undefined;
    const usage =
      (await this.repos.orgs.usageFor([org.id])).get(org.id) ?? NO_USAGE;
    return {
      ...this.toListItem(org, current?.plan_name ?? null, usage),
      statusReason: org.status_reason,
      enabledModules: effectiveModules(org.industry, org.enabled_modules),
      timezone: org.timezone,
      contactEmail: org.contact_email,
      contactPhone: org.contact_phone,
      subscription: current ? toSubscriptionView(current) : null,
      plan: plan ? toPlanView(plan) : null,
    };
  }

  /**
   * One transaction: the organisation (TRIAL), a trial subscription of the
   * chosen plan, and its first Org Admin (INVITED, Org Admin role org-wide).
   * The invite goes out after commit.
   */
  async create(
    actorId: string,
    body: CreateOrganizationBody,
  ): Promise<OrgDetail> {
    if (RESERVED_ORG_SLUGS.has(body.slug)) {
      throw new HttpError(400, MessageKey.PLATFORM_ORG_SLUG_RESERVED);
    }
    if (await this.repos.orgs.findBySlug(body.slug)) {
      throw new HttpError(409, MessageKey.PLATFORM_ORG_SLUG_TAKEN);
    }
    const plan = await this.repos.plans.findById(body.planId);
    if (!plan) throw new HttpError(404, MessageKey.PLATFORM_PLAN_NOT_FOUND);
    if (!plan.is_active) {
      throw new HttpError(409, MessageKey.PLATFORM_PLAN_INACTIVE);
    }
    if (plan.industry && plan.industry !== body.industry) {
      throw new HttpError(400, MessageKey.PLATFORM_PLAN_INDUSTRY_MISMATCH);
    }
    const orgAdminRole = await this.repos.roles.findSystemByKey("org_admin");
    if (!orgAdminRole) throw new Error("system role org_admin is missing");

    const token = randomToken();
    const orgId = await this.transaction(async (repos) => {
      const org = await repos.orgs.insertIfSlugFree({
        slug: body.slug,
        name: body.name,
        status: "TRIAL",
        status_reason: null,
        industry: body.industry,
        enabled_modules: [...MODULES_BY_INDUSTRY[body.industry]],
        timezone: body.timezone,
        contact_email: body.contactEmail,
        contact_phone: body.contactPhone ?? null,
        logo_url: null,
        logo_file_id: null,
        sms_credits_remaining: plan.sms_credits,
        default_settings: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      if (!org) throw new HttpError(409, MessageKey.PLATFORM_ORG_SLUG_TAKEN);
      await repos.subscriptions.insert(org.id, {
        plan_id: plan.id,
        kind: "TRIAL",
        cycle: null,
        start_date: utcDate(),
        end_date: utcDate(TRIAL_DAYS),
        ended_at: null,
        created_by: actorId,
        created_at: new Date(),
      });
      const admin = await repos.auth.users.insert(org.id, {
        name: body.admin.name,
        email: body.admin.email,
        phone: body.admin.phone ?? null,
        password_hash: null,
        status: "INVITED",
        persona: "org_admin",
        token_version: 0,
        preferred_language: "en",
        invite_token_hash: sha256(token),
        invite_expires_at: new Date(
          Date.now() + getConfig().auth.inviteTtlSeconds * 1000,
        ),
        last_login_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      });
      await repos.userRoles.replaceForUser(org.id, admin.id, [
        {
          roleId: orgAdminRole.id,
          scope: "ORG",
          siteIds: [],
          validFrom: null,
          validUntil: null,
        },
      ]);
      return org.id;
    });
    await this.notifier.sendInvite(
      { kind: "email", value: body.admin.email },
      token,
      body.name,
    );
    return this.detail(orgId);
  }

  async update(id: string, body: UpdateOrganizationBody): Promise<OrgDetail> {
    const org = await this.load(id);
    await this.repos.orgs.update(org.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.contactEmail !== undefined
        ? { contact_email: body.contactEmail }
        : {}),
      ...(body.contactPhone !== undefined
        ? { contact_phone: body.contactPhone }
        : {}),
      ...(body.enabledModules !== undefined
        ? { enabled_modules: body.enabledModules }
        : {}),
      updated_at: new Date(),
    });
    return this.detail(org.id);
  }

  /**
   * Suspending or cancelling also ends every tenant session of the
   * organisation; sign-in, refresh and every request already refuse a
   * suspended organisation (403 auth.orgSuspended).
   */
  async changeStatus(
    actorId: string,
    id: string,
    body: OrganizationStatusBody,
  ): Promise<OrgDetail> {
    const org = await this.load(id);
    const { from, to } = ORG_STATUS_TRANSITIONS[body.action];
    const blocks = to === "SUSPENDED" || to === "CANCELLED";
    const moved = await this.transaction(async (repos) => {
      const row = await repos.orgs.transitionStatus(
        org.id,
        from,
        to,
        blocks ? (body.reason ?? null) : null,
      );
      if (row && blocks) {
        await repos.auth.sessions.revokeAllForOrg(org.id, "org_suspended");
      }
      if (row) {
        await repos.auth.audit.record({
          orgId: org.id,
          actor: { type: "PLATFORM_USER", id: actorId },
          action: "ORG_STATUS_CHANGED",
          entityType: "organization",
          entityId: org.id,
          data: {
            action: body.action,
            from: org.status,
            to,
            reason: blocks ? (body.reason ?? null) : null,
          },
        });
      }
      return row;
    });
    if (!moved) {
      throw new HttpError(409, MessageKey.PLATFORM_ORG_STATUS_TRANSITION, {
        from: org.status,
        action: body.action,
      });
    }
    return this.detail(org.id);
  }
}
