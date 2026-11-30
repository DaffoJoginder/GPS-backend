import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { OrgDevice } from "../fleet.model.js";

/**
 * Trackers allocated to one organisation (the platform module owns the
 * inventory and allocation). Install and uninstall flip the status with a
 * single conditional UPDATE, so one device can't be installed twice even
 * by concurrent requests.
 */
export class OrgDevicesRepository extends TenantRepository<OrgDevice> {
  constructor(db: Knex) {
    super(db, Tables.DEVICES);
  }

  /** ALLOCATED → INSTALLED; undefined when the device wasn't free to install. */
  async markInstalled(
    orgId: string,
    id: string,
  ): Promise<OrgDevice | undefined> {
    const [row] = (await this.scoped(orgId)
      .where({ id, status: "ALLOCATED" })
      .update({ status: "INSTALLED", updated_at: this.db.fn.now() })
      .returning("*")) as OrgDevice[];
    return row;
  }

  /** INSTALLED → ALLOCATED (a device the platform has since marked faulty stays as it is). */
  async markUninstalled(orgId: string, id: string): Promise<void> {
    await this.scoped(orgId)
      .where({ id, status: "INSTALLED" })
      .update({ status: "ALLOCATED", updated_at: this.db.fn.now() });
  }

  async paginateDevices(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      statuses?: string[];
      /**
       * Null: every device. Otherwise devices not installed anywhere, plus
       * those installed on a vehicle at one of these sites.
       */
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<OrgDevice>> {
    const visible = query.visibleSiteIds;
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["imei", "sim_number", "model"],
      filters: { status: query.statuses },
      scope: (q) => {
        if (!visible) return;
        q.where((w) => {
          w.whereNot(`${this.table}.status`, "INSTALLED").orWhereIn(
            `${this.table}.id`,
            this.db(Tables.VEHICLE_DEVICES)
              .join(
                Tables.VEHICLES,
                `${Tables.VEHICLES}.id`,
                `${Tables.VEHICLE_DEVICES}.vehicle_id`,
              )
              .whereNull(`${Tables.VEHICLE_DEVICES}.removed_at`)
              .where(`${Tables.VEHICLE_DEVICES}.organization_id`, orgId)
              .whereIn(`${Tables.VEHICLES}.site_id`, visible)
              .select(`${Tables.VEHICLE_DEVICES}.device_id`),
          );
        });
      },
      orderBy: [{ column: "imei", direction: "asc" }],
    });
  }
}
