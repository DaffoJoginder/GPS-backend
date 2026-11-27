import { Inject, Injectable, NotImplementedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TRIAL_DAYS } from '../../../common/constants/billing.constants.js';
import { ORG_CANCELLATION_RETENTION_DAYS } from '../../../common/constants/platform.constants.js';
import { modulesForIndustry, type Industry } from '../../../common/constants/industry.constants.js';
import { INVITE_TOKEN_TTL_DAYS } from '../../../common/constants/user.constants.js';
import { AuthErrorCodes, PlatformErrorCodes } from '../../../common/constants/error-codes.js';
import { TenantPermissions } from '../../../common/constants/permissions.js';
import { paginate, parseSort } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import { normalizeEmail, randomToken, sha256 } from '../../../common/utils/crypto.util.js';
import { AbilityService } from '../../access/services/ability.service.js';
import { MessagingService } from '../../auth/services/messaging.service.js';
import { BillingService } from '../../billing/services/billing.service.js';
import type { AssignSubscriptionDto } from '../dto/assign-subscription.dto.js';
import type { CreateOrganizationDto } from '../dto/create-organization.dto.js';
import type { ImpersonateDto } from '../dto/impersonate.dto.js';
import type { ListOrganizationsDto } from '../dto/list-organizations.dto.js';
import type { OrganizationStatusDto } from '../dto/organization-status.dto.js';
import type { UpdateOrganizationDto } from '../dto/update-organization.dto.js';
import { PLATFORM_STORE, type PlatformOrg, type PlatformStore } from '../persistence/platform.store.js';
import { assertOrgStatusTransition } from '../utils/org-status.util.js';
import { assertValidSlugFormat } from '../utils/slug.util.js';

@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(PLATFORM_STORE) private readonly store: PlatformStore,
    private readonly messaging: MessagingService,
    private readonly billing: BillingService,
    private readonly abilities: AbilityService,
    private readonly config: ConfigService,
  ) {}

  retentionDays(): number {
    const raw = this.config.get<number>('platform.cancellationRetentionDays');
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
      return raw;
    }
    return ORG_CANCELLATION_RETENTION_DAYS;
  }

  async list(query: ListOrganizationsDto) {
    const { field, direction } = parseSort(query.sort, ['createdAt', 'name', 'slug', 'status'], 'createdAt');
    const { rows, total } = await this.store.listOrganizations({
      status: query.status,
      q: query.q,
      field,
      direction,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    const data = await Promise.all(rows.map((org) => this.toListItem(org)));
    return { ...paginate(data, total, query), cancellationRetentionDays: this.retentionDays() };
  }

  async detail(id: string) {
    const org = await this.requireOrg(id);
    const [subscription, usage, devices] = await Promise.all([
      this.store.findCurrentSubscription(org.id),
      this.billing.usageCounts(org.id),
      this.store.countOrgDevices(org.id),
    ]);

    return {
      ...this.toPublic(org),
      cancellationRetentionDays: this.retentionDays(),
      subscription: subscription
        ? {
            id: subscription.id,
            planId: subscription.planId,
            planName: subscription.planName,
            cycle: subscription.cycle,
            kind: subscription.kind,
            status: subscription.status,
            startDate: subscription.startDate,
            endDate: subscription.endDate,
            graceEndsAt: subscription.graceEndsAt,
          }
        : null,
      usage,
      devices,
    };
  }

  async create(dto: CreateOrganizationDto, _actor: AuthenticatedUser) {
    assertValidSlugFormat(dto.slug);

    const slug = dto.slug.toLowerCase();
    if (await this.store.orgSlugTaken(slug)) {
      throw AppError.conflict(PlatformErrorCodes.ORG_SLUG_TAKEN, 'This slug is already in use');
    }

    const plan = await this.store.findPlanById(dto.planId);
    if (!plan || !plan.isActive) {
      throw AppError.notFound(PlatformErrorCodes.PLAN_NOT_FOUND, 'Plan not found');
    }

    const inviteToken = randomToken();
    const today = new Date().toISOString().slice(0, 10);
    const trialEnd = addUtcDays(today, TRIAL_DAYS);
    const industry = (dto.industry ?? 'SCHOOL') as Industry;

    const { organization, subscription, admin } = await this.store.createOrgWithTrial({
      name: dto.name.trim(),
      slug,
      industry,
      enabledModules: modulesForIndustry(industry),
      contactEmail: normalizeEmail(dto.contactEmail),
      contactPhone: dto.contactPhone ?? null,
      planId: plan.id,
      trialStart: today,
      trialEnd,
      adminName: dto.adminName.trim(),
      adminEmail: normalizeEmail(dto.adminEmail),
      adminPhone: dto.adminPhone ?? null,
      adminPermissions: Object.values(TenantPermissions),
      inviteTokenHash: sha256(inviteToken),
      inviteExpiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
    });

    await this.store.assignGlobalOrgAdminRole(admin.id);

    this.messaging.sendInvite(dto.adminEmail, inviteToken);

    return {
      organization: this.toPublic(organization),
      subscription: {
        id: subscription.id,
        planId: plan.id,
        cycle: subscription.cycle,
        startDate: subscription.startDate,
      },
      adminInvite: { sent: true, email: normalizeEmail(dto.adminEmail) },
    };
  }

  async update(id: string, dto: UpdateOrganizationDto) {
    await this.requireOrg(id);
    const patch: { name?: string; contactEmail?: string; contactPhone?: string | null } = {};
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.contactEmail !== undefined) patch.contactEmail = normalizeEmail(dto.contactEmail);
    if (dto.contactPhone !== undefined) patch.contactPhone = dto.contactPhone;
    return this.toPublic(await this.store.updateOrg(id, patch));
  }

  async changeStatus(id: string, dto: OrganizationStatusDto, _actor: AuthenticatedUser) {
    if (dto.action === 'CANCEL' && dto.confirm !== true) {
      throw AppError.badRequest(
        PlatformErrorCodes.ORG_CANCEL_NOT_CONFIRMED,
        'Cancelling an organization requires confirm: true',
      );
    }

    const org = await this.requireOrg(id);
    const next = assertOrgStatusTransition(org.status, dto.action);

    if (next === 'CANCELLED' && this.retentionDays() === 0) {
      await this.store.bumpOrgUserTokens(org.id);
      await this.store.purgeOrg(org.id);
      return { id: org.id, status: next, purged: true };
    }

    await this.store.saveOrgStatus(org.id, next, dto.reason ?? null);

    if (next === 'SUSPENDED' || next === 'CANCELLED') {
      await this.store.bumpOrgUserTokens(org.id);
    }

    return { id: org.id, status: next };
  }

  async purgeExpired(now = new Date()) {
    const days = this.retentionDays();
    let cutoff: Date | null = null;
    if (days > 0) {
      cutoff = new Date(now);
      cutoff.setUTCDate(cutoff.getUTCDate() - days);
    }

    const rows = await this.store.findCancelledOrgsDueForPurge(cutoff);
    for (const org of rows) {
      await this.store.purgeOrg(org.id);
    }
    return { purged: rows.length };
  }

  async assignSubscription(id: string, dto: AssignSubscriptionDto) {
    const org = await this.requireOrg(id);
    const assigned = await this.billing.assignManual(org, dto);
    await this.abilities.invalidateOrganization(org.id);
    return assigned;
  }

  impersonate(_id: string, _dto: ImpersonateDto, _actor: AuthenticatedUser): Promise<unknown> {
    throw new NotImplementedException('PLT-11');
  }

  private async requireOrg(id: string) {
    const org = await this.store.findOrgById(id);
    if (!org) throw AppError.notFound(AuthErrorCodes.ORG_NOT_FOUND, 'Organization not found');
    return org;
  }

  private async toListItem(org: PlatformOrg) {
    const sub = await this.store.findCurrentSubscription(org.id);
    const usage = await this.billing.usageCounts(org.id);

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      status: org.status,
      industry: org.industry ?? 'SCHOOL',
      enabledModules: org.enabledModules ?? [],
      plan: sub?.planName ?? null,
      schools: usage.schools,
      vehicles: usage.vehicles,
      users: usage.users,
      createdAt: org.createdAt.toISOString(),
    };
  }

  private toPublic(org: PlatformOrg) {
    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      industry: org.industry ?? 'SCHOOL',
      enabledModules: org.enabledModules ?? [],
      status: org.status,
      contactEmail: org.contactEmail,
      contactPhone: org.contactPhone,
      statusReason: org.statusReason,
      createdAt: org.createdAt.toISOString(),
    };
  }
}

function addUtcDays(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
