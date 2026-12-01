import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Stop } from "../transport.model.js";

export class StopsRepository extends TenantRepository<Stop> {
  constructor(db: Knex) {
    super(db, Tables.STOPS);
  }

  async paginateStops(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      siteIds?: string[];
      /** Null: every site of the organisation. */
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<Stop>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "landmark"],
      filters: { site_id: query.siteIds },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
      },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** How many routes each stop is on. */
  async routeCounts(
    orgId: string,
    stopIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>(stopIds.map((id) => [id, 0]));
    if (stopIds.length === 0) return map;
    const rows = (await this.db(Tables.ROUTE_STOPS)
      .where({ organization_id: orgId })
      .whereIn("stop_id", stopIds)
      .groupBy("stop_id")
      .select("stop_id")
      .count({ count: "*" })) as { stop_id: string; count: string }[];
    for (const row of rows) map.set(row.stop_id, Number(row.count));
    return map;
  }

  async routesFor(
    orgId: string,
    stopId: string,
  ): Promise<{ id: string; code: string; name: string }[]> {
    const r = Tables.ROUTES;
    return (await this.db(Tables.ROUTE_STOPS)
      .join(r, `${r}.id`, `${Tables.ROUTE_STOPS}.route_id`)
      .where(`${Tables.ROUTE_STOPS}.organization_id`, orgId)
      .where(`${Tables.ROUTE_STOPS}.stop_id`, stopId)
      .orderBy(`${r}.code`, "asc")
      .select(`${r}.id`, `${r}.code`, `${r}.name`)) as {
      id: string;
      code: string;
      name: string;
    }[];
  }
}
