import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";
import type { RouteStop, RouteStopRow } from "../transport.model.js";

export class RouteStopsRepository extends TenantRepository<RouteStop> {
  constructor(db: Knex) {
    super(db, Tables.ROUTE_STOPS);
  }

  /** The routes' stops in sequence order, with the stop's fields. */
  async forRoutes(orgId: string, routeIds: string[]): Promise<RouteStopRow[]> {
    if (routeIds.length === 0) return [];
    const t = this.table;
    const s = Tables.STOPS;
    return (await this.scoped(orgId)
      .join(s, `${s}.id`, `${t}.stop_id`)
      .whereIn(`${t}.route_id`, routeIds)
      .orderBy([
        { column: `${t}.route_id` },
        { column: `${t}.sequence`, order: "asc" },
      ])
      .select(
        `${t}.*`,
        `${s}.name`,
        `${s}.landmark`,
        `${s}.latitude`,
        `${s}.longitude`,
        `${s}.radius_meters`,
      )) as RouteStopRow[];
  }

  /** Replaces a route's whole stop list (call inside a transaction, route locked). */
  async replaceForRoute(
    orgId: string,
    routeId: string,
    rows: Pick<RouteStop, "stop_id" | "sequence" | "scheduled_time">[],
  ): Promise<void> {
    await this.scoped(orgId).where({ route_id: routeId }).del();
    if (rows.length === 0) return;
    await this.db(this.table).insert(
      rows.map((row) => ({
        ...row,
        organization_id: orgId,
        route_id: routeId,
      })),
    );
  }

  /**
   * Passengers whose current or future assignment uses each stop of this
   * route (on the leg that matches the route), keyed by stop id.
   */
  async assignedCounts(
    orgId: string,
    routeId: string,
    today: string,
  ): Promise<Map<string, number>> {
    const rows = (await this.db
      .select("stop_id")
      .count({ count: "*" })
      .from(
        this.db(Tables.PASSENGER_TRANSPORT)
          .where({ organization_id: orgId })
          .where((q) =>
            q.whereNull("valid_to").orWhere("valid_to", ">=", today),
          )
          .where("pickup_route_id", routeId)
          .select("pickup_stop_id as stop_id", "passenger_id")
          .unionAll((u) =>
            u
              .from(Tables.PASSENGER_TRANSPORT)
              .where({ organization_id: orgId })
              .where((q) =>
                q.whereNull("valid_to").orWhere("valid_to", ">=", today),
              )
              .where("drop_route_id", routeId)
              .select("drop_stop_id as stop_id", "passenger_id"),
          )
          .as("legs"),
      )
      .groupBy("stop_id")) as { stop_id: string; count: string }[];
    return new Map(rows.map((r) => [r.stop_id, Number(r.count)]));
  }
}
