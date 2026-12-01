export const USAGE_METRICS = [
  "sites",
  "vehicles",
  "passengers",
  "users",
] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];

export interface UsageView {
  used: number;
  /** null = unlimited. */
  limit: number | null;
}

export interface BillingSummary {
  organization: { status: string; statusReason: string | null };
  subscription: {
    planId: string;
    planName: string;
    kind: "TRIAL" | "MANUAL";
    cycle: string | null;
    startDate: string;
    endDate: string | null;
    daysLeft: number | null;
  } | null;
  features: string[] | null;
  usage: Record<UsageMetric, UsageView>;
  /** Online payment isn't implemented (no provider). */
  checkoutAvailable: false;
}

export const BANNER_KINDS = [
  "NONE",
  "TRIAL_ENDING",
  "TRIAL_ENDED",
  "SUBSCRIPTION_ENDED",
  "INVOICE_OVERDUE",
  "OVER_LIMIT",
] as const;
export type BannerKind = (typeof BANNER_KINDS)[number];

export interface BillingBanner {
  kind: BannerKind;
  daysLeft: number | null;
  metrics: UsageMetric[];
}

/** A trial ending within this many days shows a banner. */
export const TRIAL_WARNING_DAYS = 7;

/**
 * The one banner to show, most severe first: an ended subscription or
 * trial, an overdue invoice, usage over a plan limit, a trial about to end.
 * Pure so it can be unit-tested.
 */
export function chooseBanner(input: {
  kind: "TRIAL" | "MANUAL" | null;
  daysLeft: number | null;
  overdue: boolean;
  overLimit: UsageMetric[];
}): BillingBanner {
  const { kind, daysLeft } = input;
  const none = { daysLeft: null, metrics: [] };
  if (kind === "MANUAL" && daysLeft !== null && daysLeft < 0) {
    return { kind: "SUBSCRIPTION_ENDED", ...none };
  }
  if (kind === "TRIAL" && daysLeft !== null && daysLeft < 0) {
    return { kind: "TRIAL_ENDED", ...none };
  }
  if (input.overdue) return { kind: "INVOICE_OVERDUE", ...none };
  if (input.overLimit.length > 0) {
    return { kind: "OVER_LIMIT", daysLeft: null, metrics: input.overLimit };
  }
  if (kind === "TRIAL" && daysLeft !== null && daysLeft <= TRIAL_WARNING_DAYS) {
    return { kind: "TRIAL_ENDING", daysLeft, metrics: [] };
  }
  return { kind: "NONE", ...none };
}

/** Whole days from `from` to `to` (YYYY-MM-DD). */
export function daysUntil(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}
