export const SUBSCRIPTION_STATUSES = [
  'TRIAL',
  'ACTIVE',
  'GRACE',
  'PAST_DUE',
  'SUSPENDED',
  'EXPIRED',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** Exactly one of these may be current for an organization. */
export const CURRENT_SUBSCRIPTION_STATUSES = ['TRIAL', 'ACTIVE', 'GRACE', 'PAST_DUE'] as const;

export const TRIAL_DAYS = 30;
export const TRIAL_GRACE_DAYS = 7;
export const PAST_DUE_SUSPEND_DAYS = 15;

/**
 * Core catalogue limits are sites, vehicles, users, SMS, retention.
 * `students` is a passenger-module cap (school students / shuttle riders).
 * Fleet plans keep students at 0.
 */
export const CATALOGUE_PLANS = [
  {
    name: 'Starter',
    industry: 'SCHOOL' as const,
    limits: { schools: 1, vehicles: 10, students: 500, users: 10, smsCredits: 1000, retentionDays: 90 },
    featureKeys: ['LIVE_TRACKING', 'ALERTS'],
  },
  {
    name: 'Growth',
    industry: 'SCHOOL' as const,
    limits: { schools: 5, vehicles: 50, students: 3000, users: 40, smsCredits: 5000, retentionDays: 365 },
    featureKeys: ['LIVE_TRACKING', 'ATTENDANCE', 'ALERTS'],
  },
  {
    name: 'Enterprise',
    industry: 'SCHOOL' as const,
    limits: { schools: 50, vehicles: 500, students: 25000, users: 200, smsCredits: 25000, retentionDays: 730 },
    featureKeys: ['LIVE_TRACKING', 'ATTENDANCE', 'ALERTS'],
  },
  {
    name: 'Shuttle',
    industry: 'SHUTTLE' as const,
    limits: { schools: 8, vehicles: 25, students: 400, users: 30, smsCredits: 4000, retentionDays: 365 },
    featureKeys: ['LIVE_TRACKING', 'ATTENDANCE', 'ALERTS'],
  },
  {
    name: 'Fleet',
    industry: 'FLEET' as const,
    limits: { schools: 15, vehicles: 80, students: 0, users: 25, smsCredits: 2000, retentionDays: 365 },
    featureKeys: ['LIVE_TRACKING', 'ALERTS'],
  },
] as const;
