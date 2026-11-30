import type {
  Industry,
  PlanLimits,
} from "../../../core/authorization/index.js";

export interface Plan {
  id: string;
  name: string;
  industry: Industry | null;
  max_sites: number | null;
  max_vehicles: number | null;
  max_passengers: number | null;
  max_users: number | null;
  sms_credits: number;
  retention_days: number;
  feature_keys: string[];
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface PlanView {
  id: string;
  name: string;
  industry: Industry | null;
  /** Null limits are unlimited. */
  limits: PlanLimits;
  smsCredits: number;
  retentionDays: number;
  featureKeys: string[];
  isActive: boolean;
  /** Organisations whose current subscription is on this plan. */
  organizationCount: number;
  createdAt: string;
}

export function planLimits(plan: Plan): PlanLimits {
  return {
    sites: plan.max_sites,
    vehicles: plan.max_vehicles,
    passengers: plan.max_passengers,
    users: plan.max_users,
  };
}

export function toPlanView(plan: Plan, organizationCount = 0): PlanView {
  return {
    id: plan.id,
    name: plan.name,
    industry: plan.industry,
    limits: planLimits(plan),
    smsCredits: plan.sms_credits,
    retentionDays: plan.retention_days,
    featureKeys: plan.feature_keys,
    isActive: plan.is_active,
    organizationCount,
    createdAt: plan.created_at.toISOString(),
  };
}
