import type { DeviceStatus } from "../device/device.model.js";
import type { OrgStatus } from "../organization/organization.model.js";
import type { PlatformRepos } from "../platform.repos.js";
import { utcDate } from "../subscription/subscription.model.js";

/** Trials ending within this many days are listed on the dashboard. */
const TRIAL_WARNING_DAYS = 7;
const LIST_SIZE = 5;

export interface PlatformDashboard {
  organizations: { total: number; byStatus: Record<OrgStatus, number> };
  devices: { total: number; byStatus: Record<DeviceStatus, number> };
  trialsEndingSoon: {
    organizationId: string;
    name: string;
    slug: string;
    endDate: string;
  }[];
  recentOrganizations: {
    id: string;
    name: string;
    slug: string;
    status: OrgStatus;
    createdAt: string;
  }[];
}

const sum = (counts: Record<string, number>) =>
  Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * Platform KPIs from the database only. The old dashboard called every
 * INSTALLED device "online" and reported a hard-coded 0 packets/minute; live
 * connection and packet figures now come from the gateway monitor instead.
 */
export class DashboardService {
  constructor(private readonly repos: PlatformRepos) {}

  async kpis(): Promise<PlatformDashboard> {
    const orgStatus = await this.repos.orgs.countByStatus();
    const deviceStatus = await this.repos.devices.countByStatus();
    const trials = await this.repos.subscriptions.trialsEndingBy(
      utcDate(TRIAL_WARNING_DAYS),
      LIST_SIZE,
    );
    const trialOrgs = new Map(
      (
        await this.repos.orgs.findByIds(trials.map((t) => t.organization_id))
      ).map((o) => [o.id, o]),
    );
    const recent = await this.repos.orgs.latest(LIST_SIZE);
    return {
      organizations: { total: sum(orgStatus), byStatus: orgStatus },
      devices: { total: sum(deviceStatus), byStatus: deviceStatus },
      trialsEndingSoon: trials.flatMap((t) => {
        const org = trialOrgs.get(t.organization_id);
        return org
          ? [
              {
                organizationId: org.id,
                name: org.name,
                slug: org.slug,
                endDate: t.end_date,
              },
            ]
          : [];
      }),
      recentOrganizations: recent.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        status: o.status,
        createdAt: o.created_at.toISOString(),
      })),
    };
  }
}
