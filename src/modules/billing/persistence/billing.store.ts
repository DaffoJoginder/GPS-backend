import type { Industry } from '../../../common/constants/industry.constants.js';
import type { SubscriptionStatus } from '../../../common/constants/billing.constants.js';
import type { OrgStatus, SubscriptionCycle } from '../../../common/constants/platform.constants.js';

export const BILLING_STORE = Symbol('BILLING_STORE');

export type BillingSortPage = {
  field: string;
  direction: 'ASC' | 'DESC';
  skip: number;
  take: number;
};

export type BillingPlanLimits = {
  schools: number;
  vehicles: number;
  students: number;
  users: number;
  smsCredits: number;
  retentionDays: number;
};

export type BillingOrg = {
  id: string;
  status: OrgStatus;
  statusReason: string | null;
  smsCreditsRemaining: number;
};

export type BillingPlan = {
  id: string;
  name: string;
  industry: Industry | null;
  limits: BillingPlanLimits;
  featureKeys: string[];
  isActive: boolean;
};

export type BillingSubscription = {
  id: string;
  organizationId: string;
  planId: string;
  cycle: SubscriptionCycle;
  kind: 'TRIAL' | 'PAID';
  status: SubscriptionStatus;
  startDate: string;
  endDate: string | null;
  graceEndsAt: string | null;
  plan: BillingPlan | null;
};

export type BillingInvoice = {
  id: string;
  organizationId: string;
  subscriptionId: string | null;
  number: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  kind: 'MANUAL' | 'PAYMENT';
  amountPaise: number;
  currency: string;
  gstin: string | null;
  hsn: string | null;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  pdfUrl: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: Date;
};

export type BillingUsageCounts = {
  schools: number;
  vehicles: number;
  students: number;
  users: number;
};

export type BillingSubscriptionListItem = {
  id: string;
  organizationId: string;
  organizationName: string | null;
  organizationStatus: OrgStatus | null;
  planName: string | null;
  planId: string;
  status: SubscriptionStatus;
  kind: 'TRIAL' | 'PAID';
  cycle: SubscriptionCycle;
  startDate: string;
  endDate: string | null;
  graceEndsAt: string | null;
};

export type BillingSubscriptionSummaryRow = {
  status: SubscriptionStatus;
  endDate: string | null;
  organizationStatus: OrgStatus | null;
};

export type BillingInvoiceSummaryRow = {
  status: BillingInvoice['status'];
  amountPaise: number;
};

/** Persistence port — TypeORM today, any store later. No query-engine types here. */
export interface BillingStore {
  findOrgById(id: string): Promise<BillingOrg | null>;
  findAllOrgs(): Promise<BillingOrg[]>;
  findPlanById(id: string): Promise<BillingPlan | null>;
  findCurrentSubscription(organizationId: string): Promise<BillingSubscription | null>;
  listInvoicesForOrg(
    organizationId: string,
    skip: number,
    take: number,
  ): Promise<{ rows: BillingInvoice[]; total: number }>;
  expireSubscription(id: string, today: string): Promise<void>;
  createPaidSubscription(input: {
    organizationId: string;
    planId: string;
    cycle: SubscriptionCycle;
    startDate: string;
    endDate: string | null;
  }): Promise<BillingSubscription>;
  activateOrg(id: string): Promise<void>;
  markSubscriptionGrace(id: string, graceEndsAt: string): Promise<BillingSubscription>;
  markSubscriptionPastDue(id: string): Promise<BillingSubscription>;
  suspendForNonPayment(organizationId: string, subscriptionId: string, reason: string): Promise<void>;
  countUsage(organizationId: string): Promise<BillingUsageCounts>;
  findInvoiceByProviderEvent(provider: string, providerEventId: string): Promise<BillingInvoice | null>;
  findLatestInvoiceNumberForFy(fy: string): Promise<string | null>;
  createInvoice(input: {
    organizationId: string;
    subscriptionId: string | null;
    number: string;
    status: 'ISSUED' | 'PAID';
    kind: 'MANUAL' | 'PAYMENT';
    amountPaise: number;
    periodStart: string | null;
    periodEnd: string | null;
    provider: string | null;
    providerEventId: string | null;
  }): Promise<BillingInvoice>;
  listSubscriptions(
    query: BillingSortPage & { status?: SubscriptionStatus },
  ): Promise<{ rows: BillingSubscriptionListItem[]; total: number }>;
  listCurrentAndSuspendedSubscriptions(): Promise<BillingSubscriptionSummaryRow[]>;
  listInvoiceTotals(): Promise<BillingInvoiceSummaryRow[]>;
  listInvoicesPage(skip: number, take: number): Promise<{ rows: BillingInvoice[]; total: number }>;
  findOrgNames(ids: string[]): Promise<{ id: string; name: string }[]>;
  ensureCataloguePlan(input: {
    name: string;
    industry: Industry;
    limits: BillingPlanLimits;
    featureKeys: string[];
  }): Promise<boolean>;
}
