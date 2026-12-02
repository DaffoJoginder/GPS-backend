import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";

/** Reads the notifier and delivery worker need from other modules' tables (read-only). */
export class NotificationContextRepository {
  constructor(private readonly db: Knex) {}

  /** The organisation's default settings and the site's overrides (Phase 3 settings), raw. */
  async settings(
    orgId: string,
    siteId: string | null,
  ): Promise<{ defaults: unknown; site: unknown; timezone: string }> {
    const org = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("default_settings", "timezone")) as
      { default_settings: unknown; timezone: string | null } | undefined;
    const site = siteId
      ? ((await this.db(Tables.SITES)
          .where({ organization_id: orgId, id: siteId })
          .first("settings")) as { settings: unknown } | undefined)
      : undefined;
    return {
      defaults: org?.default_settings ?? null,
      site: site?.settings ?? null,
      timezone: org?.timezone ?? "UTC",
    };
  }

  /**
   * The organisation's default settings and the overrides of its live sites
   * (every site, or only `siteIds`), raw: the channel switches a user's
   * notifications can be sent under.
   */
  async channelSettings(
    orgId: string,
    siteIds: string[] | null,
  ): Promise<{ defaults: unknown; sites: unknown[] }> {
    const org = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("default_settings")) as { default_settings: unknown } | undefined;
    const query = this.db(Tables.SITES)
      .where({ organization_id: orgId })
      .whereNull("deleted_at")
      .select("settings");
    if (siteIds) query.whereIn("id", siteIds);
    const sites = (await query) as { settings: unknown }[];
    return {
      defaults: org?.default_settings ?? null,
      sites: sites.map((s) => s.settings ?? null),
    };
  }

  /** An active user of the organisation, as the delivery worker reaches them. */
  async recipient(
    orgId: string,
    userId: string,
  ): Promise<
    | {
        phone: string | null;
        email: string | null;
        persona: string;
        timezone: string;
      }
    | undefined
  > {
    return (await this.db(`${Tables.USERS} as u`)
      .join(`${Tables.ORGANIZATIONS} as o`, "o.id", "u.organization_id")
      .where({
        "u.organization_id": orgId,
        "u.id": userId,
        "u.status": "ACTIVE",
      })
      .first("u.phone", "u.email", "u.persona", "o.timezone")) as
      | {
          phone: string | null;
          email: string | null;
          persona: string;
          timezone: string;
        }
      | undefined;
  }
}
