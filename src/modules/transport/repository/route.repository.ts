import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Route } from "../transport.model.js";

export interface RouteStopSummary {
  count: number;
  start: string | null;
  end: string | null;
}

export class RoutesRepository extends TenantRepository<Route> {
  constructor(db: Knex) {
    super(db, Tables.ROUTES);
  }

  async paginateRoutes(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      siteIds?: string[];
      shifts?: string[];
      directions?: string[];
      active?: boolean;
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<Route>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["code", "name"],
      filters: {
        site_id: query.siteIds,
        shift: query.shifts,
        direction: query.directions,
      },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
        if (query.active !== undefined) q.where("active", query.active);
      },
      orderBy: [
        { column: "code", direction: "asc" },
        { column: "id", direction: "asc" },
      ],
    });
  }

  async findByCode(
    orgId: string,
    siteId: string,
    code: string,
  ): Promise<Route | undefined> {
    return this.findOne(orgId, { site_id: siteId, code });
  }

  /** Reads the route and row-locks it until the transaction ends (stop list replacement). */
  async lockById(orgId: string, id: string): Promise<Route | undefined> {
    return (await this.scoped(orgId).where({ id }).forUpdate().first()) as
      Route | undefined;
  }

  /** Stop count and first/last scheduled time per route. */
  async stopSummaries(
    orgId: string,
    routeIds: string[],
  ): Promise<Map<string, RouteStopSummary>> {
    const map = new Map<string, RouteStopSummary>(
      routeIds.map((id) => [id, { count: 0, start: null, end: null }]),
    );
    if (routeIds.length === 0) return map;
    const rows = (await this.db(Tables.ROUTE_STOPS)
      .where({ organization_id: orgId })
      .whereIn("route_id", routeIds)
      .groupBy("route_id")
      .select(
        "route_id",
        this.db.raw("count(*)::int AS count"),
        this.db.raw("min(scheduled_time) AS start"),
        this.db.raw("max(scheduled_time) AS end"),
      )) as { route_id: string; count: number; start: string; end: string }[];
    for (const row of rows) {
      map.set(row.route_id, {
        count: row.count,
        start: row.start,
        end: row.end,
      });
    }
    return map;
  }

  /** Other active routes with this default vehicle (for the overlap check). */
  async activeOnVehicle(
    orgId: string,
    vehicleId: string,
    exceptRouteId: string | null,
  ): Promise<Route[]> {
    const query = this.scoped(orgId)
      .where({ default_vehicle_id: vehicleId, active: true })
      .orderBy("code");
    if (exceptRouteId) query.whereNot("id", exceptRouteId);
    return (await query) as Route[];
  }

  /** Active routes at these sites (null: every site), for trip generation. */
  async activeAtSites(
    orgId: string,
    siteIds: string[] | null,
  ): Promise<Route[]> {
    const query = this.scoped(orgId).where({ active: true }).orderBy("code");
    if (siteIds) query.whereIn("site_id", siteIds);
    return (await query) as Route[];
  }

  /**
   * Whether deleting the route would lose history: a trip that ran (any
   * status but SCHEDULED/CANCELLED) or any passenger assignment on it.
   */
  async hasHistory(orgId: string, routeId: string): Promise<boolean> {
    const trip = await this.db(Tables.TRIPS)
      .where({ organization_id: orgId, route_id: routeId })
      .whereNotIn("status", ["SCHEDULED", "CANCELLED"])
      .first("id");
    if (trip) return true;
    const assignment = await this.db(Tables.PASSENGER_TRANSPORT)
      .where({ organization_id: orgId })
      .where((q) =>
        q.where("pickup_route_id", routeId).orWhere("drop_route_id", routeId),
      )
      .first("id");
    return Boolean(assignment);
  }
}
