import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError, toListResult } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  toInvoiceView,
  type InvoiceStatus,
  type InvoiceView,
  type PlatformRepos,
} from "../platform/index.js";
import { dateInZone } from "../transport/index.js";
import {
  chooseBanner,
  daysUntil,
  USAGE_METRICS,
  type BillingBanner,
  type BillingSummary,
  type UsageMetric,
} from "./billing.model.js";

/**
 * The tenant side of billing: the current plan, usage against its limits,
 * invoices, and the banner every signed-in user sees. The data belongs to
 * the platform module (plans, subscriptions, invoices); this module only
 * reads it through the platform's public repositories.
 */
export class BillingService {
  constructor(
    private readonly repos: PlatformRepos,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async load(orgId: string) {
    const org = await this.repos.orgs.findById(orgId);
    if (!org) throw new HttpError(404, MessageKey.PLATFORM_ORG_NOT_FOUND);
    const [subscription, usage] = await Promise.all([
      this.repos.subscriptions.current(orgId),
      this.repos.orgs.usageFor([orgId]),
    ]);
    const today = dateInZone(this.now(), org.timezone);
    const daysLeft = subscription?.end_date
      ? daysUntil(today, subscription.end_date)
      : null;
    const counts = usage.get(orgId)!;
    const limits: Record<UsageMetric, number | null> = {
      sites: subscription?.max_sites ?? null,
      vehicles: subscription?.max_vehicles ?? null,
      passengers: subscription?.max_passengers ?? null,
      users: subscription?.max_users ?? null,
    };
    return { org, subscription, daysLeft, counts, limits };
  }

  async summary(actor: Actor): Promise<BillingSummary> {
    const { org, subscription, daysLeft, counts, limits } = await this.load(
      getActorOrgId(actor),
    );
    const usage = Object.fromEntries(
      USAGE_METRICS.map((m) => [m, { used: counts[m], limit: limits[m] }]),
    ) as BillingSummary["usage"];
    return {
      organization: { status: org.status, statusReason: org.status_reason },
      subscription: subscription
        ? {
            planId: subscription.plan_id,
            planName: subscription.plan_name,
            kind: subscription.kind,
            cycle: subscription.cycle,
            startDate: subscription.start_date,
            endDate: subscription.end_date,
            daysLeft,
          }
        : null,
      features: subscription ? subscription.plan_feature_keys : null,
      usage,
      checkoutAvailable: false,
    };
  }

  async banner(actor: Actor): Promise<BillingBanner> {
    const orgId = getActorOrgId(actor);
    const { subscription, daysLeft, counts, limits } = await this.load(orgId);
    return chooseBanner({
      kind: subscription?.kind ?? null,
      daysLeft,
      overdue: await this.repos.invoices.hasOverdue(orgId),
      overLimit: USAGE_METRICS.filter(
        (m) => limits[m] !== null && counts[m] > limits[m]!,
      ),
    });
  }

  async invoices(
    actor: Actor,
    status: string[] | undefined,
    page: number,
    pageSize: number,
  ) {
    const { data, total } = await this.repos.invoices.list(
      getActorOrgId(actor),
      { status: status as InvoiceStatus[] | undefined },
      page,
      pageSize,
    );
    return toListResult(data.map(toInvoiceView), total, page, pageSize);
  }

  async invoice(actor: Actor, id: string): Promise<InvoiceView> {
    const row = await this.repos.invoices.view(getActorOrgId(actor), id);
    if (!row) throw new HttpError(404, MessageKey.BILLING_INVOICE_NOT_FOUND);
    return toInvoiceView(row);
  }
}
