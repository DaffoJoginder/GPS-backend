import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Trip, TripStatus } from "../transport.model.js";

export class TripsRepository extends TenantRepository<Trip> {
  constructor(db: Knex) {
    super(db, Tables.TRIPS);
  }

  /** SQL matching trips whose driver or attendant profile is linked to `userId`. */
  private crewOf(q: Knex.QueryBuilder, userId: string): void {
    q.whereExists((sub) =>
      sub
        .select(this.db.raw("1"))
        .from(`${Tables.STAFF_PROFILES} as sp`)
        .whereRaw(
          `sp.organization_id = ${this.table}.organization_id
           AND sp.id IN (${this.table}.driver_staff_id, ${this.table}.attendant_staff_id)`,
        )
        .where("sp.user_id", userId),
    );
  }

  async paginateTrips(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      date: string;
      siteIds?: string[];
      routeIds?: string[];
      statuses?: string[];
      /** Null: every site. */
      visibleSiteIds: string[] | null;
      /** Only trips this user crews (trip.view.own). */
      crewUserId?: string;
    },
  ): Promise<PaginateResult<Trip>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      filters: {
        site_id: query.siteIds,
        route_id: query.routeIds,
        status: query.statuses,
      },
      scope: (q) => {
        q.where("trip_date", query.date);
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
        if (query.crewUserId) this.crewOf(q, query.crewUserId);
      },
      orderBy: [
        { column: "planned_start", direction: "asc" },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** Whether the user is the trip's driver or attendant (through their staff profile). */
  async isCrew(
    orgId: string,
    tripId: string,
    userId: string,
  ): Promise<boolean> {
    const q = this.scoped(orgId).where(`${this.table}.id`, tripId);
    this.crewOf(q, userId);
    return Boolean(await q.first(`${this.table}.id`));
  }

  /** Inserts unless the route already has a trip that day; undefined when it does. */
  async insertIfAbsent(
    orgId: string,
    row: Omit<Trip, "id" | "organization_id" | "created_at" | "updated_at">,
  ): Promise<Trip | undefined> {
    const [created] = (await this.db(this.table)
      .insert({ ...row, organization_id: orgId })
      .onConflict(["route_id", "trip_date"])
      .ignore()
      .returning("*")) as Trip[];
    return created;
  }

  /**
   * Conditional status change: only applies while the trip is in one of
   * `from`, so two racing requests can't both start (or end) it.
   */
  async transition(
    orgId: string,
    id: string,
    from: readonly TripStatus[],
    patch: Partial<Trip>,
  ): Promise<Trip | undefined> {
    const [row] = (await this.scoped(orgId)
      .where({ id })
      .whereIn("status", from)
      .update({ ...patch, updated_at: this.db.fn.now() })
      .returning("*")) as Trip[];
    return row;
  }

  async lockById(orgId: string, id: string): Promise<Trip | undefined> {
    return (await this.scoped(orgId).where({ id }).forUpdate().first()) as
      Trip | undefined;
  }

  // --- Scheduler: across organisations, by explicit name -------------------

  /** SCHEDULED trips whose planned start is before `cutoff` become MISSED; returns them. */
  async markMissedAcrossOrgs(cutoff: Date, note: string): Promise<Trip[]> {
    return (await this.db(this.table)
      .where({ status: "SCHEDULED" })
      .where("planned_start", "<", cutoff)
      .update({
        status: "MISSED",
        note,
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as Trip[];
  }

  /** IN_PROGRESS trips whose planned end is before `cutoff` are completed; returns them. */
  async autoEndAcrossOrgs(
    cutoff: Date,
    now: Date,
    note: string,
  ): Promise<Trip[]> {
    return (await this.db(this.table)
      .where({ status: "IN_PROGRESS" })
      .where("planned_end", "<", cutoff)
      .update({
        status: "COMPLETED",
        ended_at: now,
        note,
        updated_at: this.db.fn.now(),
      })
      .returning("*")) as Trip[];
  }
}
