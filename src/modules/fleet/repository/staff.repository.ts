import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { StaffProfile } from "../fleet.model.js";

export class StaffRepository extends TenantRepository<StaffProfile> {
  constructor(db: Knex) {
    super(db, Tables.STAFF_PROFILES);
  }

  async paginateStaff(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      kinds?: string[];
      statuses?: string[];
      siteIds?: string[];
      /** Null: every profile; otherwise only profiles at these sites. */
      visibleSiteIds: string[] | null;
      /** Only the profile linked to this user (callers who can't manage staff). */
      onlyUserId?: string;
    },
  ): Promise<PaginateResult<StaffProfile>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "phone", "email", "licence_number"],
      filters: {
        kind: query.kinds,
        status: query.statuses,
        site_id: query.siteIds,
      },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
        if (query.onlyUserId) q.where("user_id", query.onlyUserId);
      },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }
}
