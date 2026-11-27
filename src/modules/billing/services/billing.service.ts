import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  PAST_DUE_SUSPEND_DAYS,
  TRIAL_GRACE_DAYS,
} from '../../../common/constants/billing.constants.js';
import { AuthErrorCodes, BillingErrorCodes, CommonErrorCodes, PlatformErrorCodes, RbacErrorCodes } from '../../../common/constants/error-codes.js';
import type { OrgStatus } from '../../../common/constants/platform.constants.js';
import { paginate } from '../../../common/dto/pagination.dto.js';
import { AppError } from '../../../common/errors/app.error.js';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.js';
import type { AssignSubscriptionDto } from '../../platform/dto/assign-subscription.dto.js';
import { financialYearLabel, nextInvoiceNumber } from '../utils/financial-year.util.js';
import type { ListInvoicesDto } from '../dto/list-invoices.dto.js';
import {
  BILLING_STORE,
  type BillingInvoice,
  type BillingOrg,
  type BillingPlan,
  type BillingStore,
  type BillingSubscription,
} from '../persistence/billing.store.js';

@Injectable()
export class BillingService {
  constructor(@Inject(BILLING_STORE) private readonly store: BillingStore) {}

  async current(actor: AuthenticatedUser) {
    const org = await this.requireOrg(actor);
    const subscription = await this.applyLifecycle(org);
    if (!subscription) {
      throw AppError.notFound(BillingErrorCodes.SUBSCRIPTION_NOT_FOUND, 'No active subscription');
    }
    return this.toSubscriptionPublic(org, subscription);
  }

  async usage(actor: AuthenticatedUser) {
    const org = await this.requireOrg(actor);
    const subscription = await this.applyLifecycle(org);
    const counts = await this.store.countUsage(org.id);
    const limits = subscription?.plan?.limits;
    return {
      ...this.toSubscriptionPublic(org, subscription),
      usage: {
        schools: { current: counts.schools, limit: limits?.schools ?? null },
        vehicles: { current: counts.vehicles, limit: limits?.vehicles ?? null },
        students: { current: counts.students, limit: limits?.students ?? null },
        users: { current: counts.users, limit: limits?.users ?? null },
        smsCredits: { current: org.smsCreditsRemaining, limit: limits?.smsCredits ?? null },
        historyRetentionDays: { current: limits?.retentionDays ?? null, limit: limits?.retentionDays ?? null },
      },
    };
  }

  async listInvoices(query: ListInvoicesDto, actor: AuthenticatedUser) {
    const org = await this.requireOrg(actor);
    const { rows, total } = await this.store.listInvoicesForOrg(
      org.id,
      (query.page - 1) * query.limit,
      query.limit,
    );
    return paginate(rows.map((row) => this.toInvoicePublic(row)), total, query);
  }

  checkout(): never {
    throw new AppError(
      CommonErrorCodes.NOT_IMPLEMENTED,
      'Online checkout (Razorpay / Stripe) is not available yet.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }

  changePlan(): never {
    throw new AppError(
      CommonErrorCodes.NOT_IMPLEMENTED,
      'Online upgrade and proration are not available yet. Ask a Super Admin to assign a plan.',
      HttpStatus.NOT_IMPLEMENTED,
    );
  }

  async assignManual(org: { id: string; status: OrgStatus }, dto: AssignSubscriptionDto) {
    const plan = await this.store.findPlanById(dto.planId);
    if (!plan || !plan.isActive) {
      throw AppError.notFound(PlatformErrorCodes.PLAN_NOT_FOUND, 'Plan not found');
    }

    const counts = await this.store.countUsage(org.id);
    this.assertUsageFitsPlan(counts, plan);

    const today = new Date().toISOString().slice(0, 10);
    const previous = await this.store.findCurrentSubscription(org.id);
    if (previous) {
      await this.store.expireSubscription(previous.id, today);
    }

    const subscription = await this.store.createPaidSubscription({
      organizationId: org.id,
      planId: plan.id,
      cycle: dto.cycle,
      startDate: dto.startDate.slice(0, 10),
      endDate: dto.endDate ? dto.endDate.slice(0, 10) : null,
    });

    if (org.status === 'TRIAL' || org.status === 'SUSPENDED') {
      await this.store.activateOrg(org.id);
    }

    const invoice = await this.issueInvoice({
      organizationId: org.id,
      subscriptionId: subscription.id,
      kind: 'MANUAL',
      periodStart: subscription.startDate,
      periodEnd: subscription.endDate,
    });

    return {
      id: subscription.id,
      planId: plan.id,
      planName: plan.name,
      cycle: subscription.cycle,
      kind: subscription.kind,
      status: subscription.status,
      startDate: subscription.startDate,
      endDate: subscription.endDate,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
    };
  }

  async runLifecycleSweep() {
    const orgs = await this.store.findAllOrgs();
    let processed = 0;
    for (const org of orgs) {
      await this.applyLifecycle(org);
      processed += 1;
    }
    return { processed };
  }

  usageCounts(organizationId: string) {
    return this.store.countUsage(organizationId);
  }

  assertUsageFitsPlan(
    counts: { schools: number; vehicles: number; students: number; users: number },
    plan: Pick<BillingPlan, 'name' | 'limits'>,
  ) {
    const checks: [keyof typeof counts, number | undefined][] = [
      ['schools', plan.limits?.schools],
      ['vehicles', plan.limits?.vehicles],
      ['students', plan.limits?.students],
      ['users', plan.limits?.users],
    ];
    for (const [key, limit] of checks) {
      if (limit !== undefined && counts[key] > limit) {
        throw AppError.badRequest(
          PlatformErrorCodes.PLAN_LIMIT_BELOW_USAGE,
          `Current ${key} usage (${counts[key]}) exceeds the ${plan.name} limit of ${limit}.`,
          { metric: key, current: counts[key], limit },
        );
      }
    }
  }

  async issueInvoice(input: {
    organizationId: string;
    subscriptionId: string | null;
    kind: 'MANUAL' | 'PAYMENT';
    periodStart: string | null;
    periodEnd: string | null;
    amountPaise?: number;
    provider?: string | null;
    providerEventId?: string | null;
  }) {
    if (input.provider && input.providerEventId) {
      const existing = await this.store.findInvoiceByProviderEvent(input.provider, input.providerEventId);
      if (existing) return existing;
    }

    const fy = financialYearLabel();
    const latestNumber = await this.store.findLatestInvoiceNumberForFy(fy);

    return this.store.createInvoice({
      organizationId: input.organizationId,
      subscriptionId: input.subscriptionId,
      number: nextInvoiceNumber(latestNumber),
      status: input.kind === 'PAYMENT' ? 'PAID' : 'ISSUED',
      kind: input.kind,
      amountPaise: input.amountPaise ?? 0,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      provider: input.provider ?? null,
      providerEventId: input.providerEventId ?? null,
    });
  }

  toInvoicePublic(row: BillingInvoice, organizationName?: string) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      organizationName: organizationName ?? null,
      subscriptionId: row.subscriptionId,
      number: row.number,
      status: row.status,
      kind: row.kind,
      amountPaise: row.amountPaise,
      currency: row.currency,
      gst: {
        gstin: row.gstin,
        hsn: row.hsn,
        cgstPaise: row.cgstPaise,
        sgstPaise: row.sgstPaise,
        igstPaise: row.igstPaise,
      },
      pdfUrl: row.pdfUrl,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async applyLifecycle(org: BillingOrg) {
    let subscription = await this.store.findCurrentSubscription(org.id);
    if (!subscription) return null;

    const today = new Date().toISOString().slice(0, 10);

    if (subscription.status === 'TRIAL' && subscription.endDate && subscription.endDate < today) {
      subscription = await this.store.markSubscriptionGrace(
        subscription.id,
        addDays(subscription.endDate, TRIAL_GRACE_DAYS),
      );
    }

    if (subscription.status === 'GRACE' && subscription.graceEndsAt && subscription.graceEndsAt < today) {
      await this.store.suspendForNonPayment(org.id, subscription.id, 'Trial ended and grace period expired');
    }

    if (subscription.status === 'ACTIVE' && subscription.endDate && subscription.endDate < today) {
      subscription = await this.store.markSubscriptionPastDue(subscription.id);
    }

    if (subscription.status === 'PAST_DUE' && subscription.endDate) {
      const suspendOn = addDays(subscription.endDate, PAST_DUE_SUSPEND_DAYS);
      if (suspendOn < today) {
        await this.store.suspendForNonPayment(org.id, subscription.id, 'Invoice unpaid after the grace period');
      }
    }

    return this.store.findCurrentSubscription(org.id);
  }

  private toSubscriptionPublic(org: BillingOrg, subscription: BillingSubscription | null) {
    return {
      organizationStatus: org.status,
      organizationStatusReason: org.statusReason,
      warning: this.warningFor(org, subscription),
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            kind: subscription.kind,
            cycle: subscription.cycle,
            startDate: subscription.startDate,
            endDate: subscription.endDate,
            graceEndsAt: subscription.graceEndsAt,
            plan: subscription.plan
              ? {
                  id: subscription.plan.id,
                  name: subscription.plan.name,
                  limits: subscription.plan.limits,
                  featureKeys: subscription.plan.featureKeys,
                }
              : null,
          }
        : null,
    };
  }

  private warningFor(org: BillingOrg, subscription: BillingSubscription | null) {
    if (org.status === 'SUSPENDED' || subscription?.status === 'SUSPENDED') {
      return {
        code: 'SUSPENDED' as const,
        message: org.statusReason ?? 'This workspace is suspended. Pay or renew to restore write access.',
      };
    }
    if (subscription?.status === 'GRACE') {
      return {
        code: 'GRACE' as const,
        message: `Trial ended. Read-only grace until ${subscription.graceEndsAt ?? 'the grace deadline'}.`,
      };
    }
    if (subscription?.status === 'PAST_DUE') {
      return {
        code: 'PAST_DUE' as const,
        message: `Payment is past due${subscription.endDate ? ` since ${subscription.endDate}` : ''}. The workspace will be suspended if unpaid.`,
      };
    }
    return null;
  }

  private async requireOrg(actor: AuthenticatedUser) {
    if (!actor.organizationId) {
      throw AppError.forbidden(RbacErrorCodes.TENANT_ONLY, 'Tenant access only');
    }
    const org = await this.store.findOrgById(actor.organizationId);
    if (!org) throw AppError.notFound(AuthErrorCodes.ORG_NOT_FOUND, 'Organization not found');
    return org;
  }
}

function addDays(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
