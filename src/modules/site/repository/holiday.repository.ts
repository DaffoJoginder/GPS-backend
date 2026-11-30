import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { SiteHoliday } from "../site.model.js";

export class HolidaysRepository extends TenantRepository<SiteHoliday> {
  constructor(db: Knex) {
    super(db, Tables.SITE_HOLIDAYS);
  }

  async listForSite(orgId: string, siteId: string): Promise<SiteHoliday[]> {
    return (await this.scoped(orgId)
      .where({ site_id: siteId })
      .orderBy("date", "asc")) as SiteHoliday[];
  }

  /** Holidays that suspend transport at these sites between two dates (inclusive). */
  async suspendingBetween(
    orgId: string,
    siteIds: string[],
    from: string,
    to: string,
  ): Promise<SiteHoliday[]> {
    if (siteIds.length === 0) return [];
    return (await this.scoped(orgId)
      .whereIn("site_id", siteIds)
      .where("suspends_transport", true)
      .whereBetween("date", [from, to])) as SiteHoliday[];
  }

  /** Inserts unless the site already has a holiday that day; undefined when it does. */
  async insertIfFree(
    orgId: string,
    row: Pick<SiteHoliday, "site_id" | "date" | "name" | "suspends_transport">,
  ): Promise<SiteHoliday | undefined> {
    const [created] = (await this.db(this.table)
      .insert({ ...row, organization_id: orgId })
      .onConflict(["site_id", "date"])
      .ignore()
      .returning("*")) as SiteHoliday[];
    return created;
  }

  async deleteForSite(
    orgId: string,
    siteId: string,
    id: string,
  ): Promise<boolean> {
    const deleted = (await this.scoped(orgId)
      .where({ id, site_id: siteId })
      .del()) as number;
    return deleted > 0;
  }
}
