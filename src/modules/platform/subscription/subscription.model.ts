export const SUBSCRIPTION_CYCLES = ["MONTHLY", "ANNUAL"] as const;
export type SubscriptionCycle = (typeof SUBSCRIPTION_CYCLES)[number];

/** Every new organisation starts on a trial of its chosen plan. */
export const TRIAL_DAYS = 30;

export interface Subscription {
  id: string;
  organization_id: string;
  plan_id: string;
  kind: "TRIAL" | "MANUAL";
  cycle: SubscriptionCycle | null;
  /** 'YYYY-MM-DD' (date columns are read as text). */
  start_date: string;
  end_date: string | null;
  /** Set when a later subscription replaced this one; null for the current one. */
  ended_at: Date | null;
  created_by: string | null;
  created_at: Date;
}

/** A subscription with its plan's name and limits, as listed. */
export interface SubscriptionWithPlan extends Subscription {
  plan_name: string;
  plan_feature_keys: string[];
  max_sites: number | null;
  max_vehicles: number | null;
  max_passengers: number | null;
  max_users: number | null;
}

export interface SubscriptionView {
  id: string;
  planId: string;
  planName: string;
  kind: Subscription["kind"];
  cycle: SubscriptionCycle | null;
  startDate: string;
  endDate: string | null;
  current: boolean;
  endedAt: string | null;
  createdAt: string;
}

export function toSubscriptionView(
  row: SubscriptionWithPlan,
): SubscriptionView {
  return {
    id: row.id,
    planId: row.plan_id,
    planName: row.plan_name,
    kind: row.kind,
    cycle: row.cycle,
    startDate: row.start_date,
    endDate: row.end_date,
    current: row.ended_at === null,
    endedAt: row.ended_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

/** Today in UTC as 'YYYY-MM-DD', plus `days`. */
export function utcDate(days = 0, from = new Date()): string {
  const date = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}
