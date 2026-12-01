import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Vehicle } from "../fleet.model.js";

/** Vehicles of one organisation; soft-deleted ones are invisible here. */
export class VehiclesRepository extends TenantRepository<Vehicle> {
  constructor(db: Knex) {
    super(db, Tables.VEHICLES);
  }

  protected override scoped(orgId: string): Knex.QueryBuilder {
    return super.scoped(orgId).whereNull(`${this.table}.deleted_at`);
  }

  async findByRegistration(
    orgId: string,
    registration: string,
  ): Promise<Vehicle | undefined> {
    return (await this.scoped(orgId)
      .where({ registration_number: registration })
      .first()) as Vehicle | undefined;
  }

  async paginateVehicles(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      statuses?: string[];
      siteIds?: string[];
      /** Null: every vehicle; otherwise only vehicles at these sites (never site-less ones). */
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<Vehicle>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search?.replace(/\s+/g, ""),
      searchColumns: ["registration_number", "make", "model"],
      filters: { status: query.statuses, site_id: query.siteIds },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
      },
      orderBy: [
        { column: "registration_number", direction: "asc" },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** Vehicles counted against the plan limit (every vehicle not deleted). */
  async countLive(orgId: string): Promise<number> {
    return this.count(orgId);
  }

  /** Reads the vehicle and row-locks it until the transaction ends (install/uninstall/delete). */
  async lockById(orgId: string, id: string): Promise<Vehicle | undefined> {
    return (await this.scoped(orgId).where({ id }).forUpdate().first()) as
      Vehicle | undefined;
  }

  /**
   * Row-locks the organisation, so concurrent creates that check the plan's
   * vehicle limit run one at a time.
   */
  async lockOrganization(orgId: string): Promise<void> {
    await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .forUpdate()
      .first("id");
  }

  async softDelete(orgId: string, id: string): Promise<boolean> {
    const changed = (await this.scoped(orgId).where({ id }).update({
      deleted_at: this.db.fn.now(),
      updated_at: this.db.fn.now(),
    })) as number;
    return changed > 0;
  }
}
