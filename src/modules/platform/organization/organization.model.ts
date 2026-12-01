import type { Organization } from "../../auth/index.js";
import type { PlanView } from "../plan/plan.model.js";
import type { SubscriptionView } from "../subscription/subscription.model.js";

export type OrgStatus = Organization["status"];

export const ORG_STATUS_ACTIONS = [
  "ACTIVATE",
  "SUSPEND",
  "REACTIVATE",
  "CANCEL",
] as const;
export type OrgStatusAction = (typeof ORG_STATUS_ACTIONS)[number];

/** Which statuses each action moves from, and where to. */
export const ORG_STATUS_TRANSITIONS: Record<
  OrgStatusAction,
  { from: OrgStatus[]; to: OrgStatus }
> = {
  ACTIVATE: { from: ["TRIAL"], to: "ACTIVE" },
  SUSPEND: { from: ["TRIAL", "ACTIVE"], to: "SUSPENDED" },
  REACTIVATE: { from: ["SUSPENDED"], to: "ACTIVE" },
  CANCEL: { from: ["TRIAL", "ACTIVE", "SUSPENDED"], to: "CANCELLED" },
};

/** Kept free for platform infrastructure (subdomains, paths). */
export const RESERVED_ORG_SLUGS = new Set([
  "www",
  "api",
  "app",
  "admin",
  "platform",
  "static",
  "ws",
]);

/** What an organisation uses now, compared against its plan's limits. */
export interface OrgUsage {
  /** Staff seats: invited or active users, parents excluded. */
  users: number;
  sites: number;
  /** Vehicles not deleted (counted against the plan's vehicle limit). */
  vehicles: number;
  /** Devices allocated or installed. */
  devices: number;
  /** Passengers who haven't left (counted against the plan's passenger limit). */
  passengers: number;
}

/** A row of the organisation picker (GET /api/platform/organizations/options). */
export interface OrgOption {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
}

export interface OrgListItem {
  id: string;
  name: string;
  slug: string;
  status: OrgStatus;
  industry: string;
  planName: string | null;
  usage: OrgUsage;
  createdAt: string;
}

export interface OrgDetail extends OrgListItem {
  statusReason: string | null;
  enabledModules: string[];
  timezone: string;
  contactEmail: string | null;
  contactPhone: string | null;
  subscription: SubscriptionView | null;
  plan: PlanView | null;
}
