import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type {
  AttendanceRow,
  ChildRow,
  ChildTripRow,
  LegRow,
  SettingsRow,
  StopEventRow,
} from "../parent.model.js";

/**
 * Reads for the parent portal. Every query takes the caller's orgId and
 * filters by it; a child is reachable only through the caller's own
 * passenger_guardians link (never by passenger id alone).
 */
export class ParentRepository {
  constructor(private readonly db: Knex) {}

  private childQuery(orgId: string, userId: string): Knex.QueryBuilder {
    return this.db(`${Tables.PASSENGERS} as p`)
      .join(`${Tables.PASSENGER_GUARDIANS} as g`, (j) =>
        j
          .on("g.passenger_id", "p.id")
          .andOn("g.organization_id", "p.organization_id"),
      )
      .join(`${Tables.SITES} as s`, (j) =>
        j
          .on("s.id", "p.site_id")
          .andOn("s.organization_id", "p.organization_id"),
      )
      .where("p.organization_id", orgId)
      .where("g.user_id", userId)
      .whereNot("p.status", "LEFT")
      .select(
        "p.id",
        "p.site_id",
        "s.name as site_name",
        "p.first_name",
        "p.last_name",
        "p.photo_url",
        "p.profile",
        "p.status",
        "g.relation",
      );
  }

  async children(orgId: string, userId: string): Promise<ChildRow[]> {
    return (await this.childQuery(orgId, userId).orderByRaw(
      "lower(p.first_name) asc, p.id asc",
    )) as ChildRow[];
  }

  async child(
    orgId: string,
    userId: string,
    passengerId: string,
  ): Promise<ChildRow | undefined> {
    return (await this.childQuery(orgId, userId)
      .where("p.id", passengerId)
      .first()) as ChildRow | undefined;
  }

  /** The assignment in force on `today` (else the next future one) per passenger. */
  async legs(
    orgId: string,
    passengerIds: string[],
    today: string,
  ): Promise<Map<string, LegRow>> {
    const map = new Map<string, LegRow>();
    if (passengerIds.length === 0) return map;
    const rows = (await this.db(`${Tables.PASSENGER_TRANSPORT} as pt`)
      .leftJoin(`${Tables.ROUTES} as pr`, "pr.id", "pt.pickup_route_id")
      .leftJoin(`${Tables.STOPS} as ps`, "ps.id", "pt.pickup_stop_id")
      .leftJoin(`${Tables.ROUTES} as dr`, "dr.id", "pt.drop_route_id")
      .leftJoin(`${Tables.STOPS} as ds`, "ds.id", "pt.drop_stop_id")
      .where("pt.organization_id", orgId)
      .whereIn("pt.passenger_id", passengerIds)
      .where((q) =>
        q.whereNull("pt.valid_to").orWhere("pt.valid_to", ">=", today),
      )
      .orderBy("pt.valid_from", "asc")
      .select(
        "pt.passenger_id",
        "pt.pickup_route_id",
        "pr.code as pickup_route_code",
        "pr.name as pickup_route_name",
        "pt.pickup_stop_id",
        "ps.name as pickup_stop_name",
        "pt.drop_route_id",
        "dr.code as drop_route_code",
        "dr.name as drop_route_name",
        "pt.drop_stop_id",
        "ds.name as drop_stop_name",
      )) as LegRow[];
    for (const row of rows) {
      if (!map.has(row.passenger_id)) map.set(row.passenger_id, row);
    }
    return map;
  }

  /**
   * Trips the passenger rides: a trip on their pick-up or drop route on a
   * date their assignment covers, with the stop of that leg.
   */
  private childTrips(orgId: string, passengerId: string): Knex.QueryBuilder {
    const reached = `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id AND e.status <> 'PENDING')`;
    const total = `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id)`;
    return this.db(`${Tables.TRIPS} as t`)
      .join(`${Tables.PASSENGER_TRANSPORT} as pt`, (j) =>
        j
          .on("pt.organization_id", "t.organization_id")
          .andOn(
            this.db.raw("t.route_id IN (pt.pickup_route_id, pt.drop_route_id)"),
          )
          .andOn("pt.valid_from", "<=", "t.trip_date")
          .andOn(
            this.db.raw("(pt.valid_to IS NULL OR pt.valid_to >= t.trip_date)"),
          ),
      )
      .join(`${Tables.ROUTES} as r`, (j) =>
        j
          .on("r.id", "t.route_id")
          .andOn("r.organization_id", "t.organization_id"),
      )
      .leftJoin(`${Tables.VEHICLES} as v`, (j) =>
        j
          .on("v.id", "t.vehicle_id")
          .andOn("v.organization_id", "t.organization_id"),
      )
      .leftJoin(`${Tables.STAFF_PROFILES} as dsp`, (j) =>
        j
          .on("dsp.id", "t.driver_staff_id")
          .andOn("dsp.organization_id", "t.organization_id"),
      )
      .where("t.organization_id", orgId)
      .where("pt.passenger_id", passengerId)
      .select(
        "t.id",
        "t.site_id",
        "t.trip_date",
        "t.status",
        "t.route_id",
        "r.code as route_code",
        "r.name as route_name",
        "r.direction",
        "t.vehicle_id",
        "v.registration_number",
        "dsp.name as driver_name",
        "dsp.phone as driver_phone",
        "t.planned_start",
        "t.planned_end",
        "t.started_at",
        "t.ended_at",
        this.db.raw(
          "CASE WHEN t.route_id = pt.pickup_route_id THEN pt.pickup_stop_id ELSE pt.drop_stop_id END AS child_stop_id",
        ),
        this.db.raw(`${reached} AS reached`),
        this.db.raw(`${total} AS total`),
      );
  }

  /** Candidates for the current trip: running ones, scheduled ones up to `until`, and today's. */
  async aroundToday(
    orgId: string,
    passengerId: string,
    today: string,
    until: string,
  ): Promise<ChildTripRow[]> {
    return (await this.childTrips(orgId, passengerId).where((q) =>
      q
        .where("t.status", "IN_PROGRESS")
        .orWhere("t.trip_date", today)
        .orWhere((s) =>
          s
            .where("t.status", "SCHEDULED")
            .whereBetween("t.trip_date", [today, until]),
        ),
    )) as ChildTripRow[];
  }

  /** Trips on or before `today` back to `from`, newest first, capped. */
  async history(
    orgId: string,
    passengerId: string,
    from: string,
    today: string,
    limit: number,
  ): Promise<ChildTripRow[]> {
    return (await this.childTrips(orgId, passengerId)
      .whereBetween("t.trip_date", [from, today])
      .whereNot("t.status", "SCHEDULED")
      .orderBy([
        { column: "t.planned_start", order: "desc" },
        { column: "t.id", order: "asc" },
      ])
      .limit(limit)) as ChildTripRow[];
  }

  async stopEvents(orgId: string, tripId: string): Promise<StopEventRow[]> {
    return (await this.db(`${Tables.TRIP_STOP_EVENTS} as e`)
      .join(`${Tables.STOPS} as st`, (j) =>
        j
          .on("st.id", "e.stop_id")
          .andOn("st.organization_id", "e.organization_id"),
      )
      .where("e.organization_id", orgId)
      .where("e.trip_id", tripId)
      .orderBy("e.sequence", "asc")
      .select(
        "e.stop_id",
        "e.sequence",
        "st.name",
        "st.latitude",
        "st.longitude",
        "e.status",
        "e.arrived_at",
        "e.departed_at",
      )) as StopEventRow[];
  }

  async attendance(
    orgId: string,
    passengerId: string,
    tripIds: string[],
  ): Promise<AttendanceRow[]> {
    if (tripIds.length === 0) return [];
    return (await this.db(Tables.TRIP_ATTENDANCE)
      .where({ organization_id: orgId, passenger_id: passengerId })
      .whereIn("trip_id", tripIds)
      .select("trip_id", "event", "marked_at")) as AttendanceRow[];
  }

  /** The organisation defaults and the site's overrides (driver-phone visibility). */
  async settings(
    orgId: string,
    siteId: string,
  ): Promise<SettingsRow | undefined> {
    return (await this.db(`${Tables.SITES} as s`)
      .join(`${Tables.ORGANIZATIONS} as o`, "o.id", "s.organization_id")
      .where("s.organization_id", orgId)
      .where("s.id", siteId)
      .first("o.default_settings", "s.settings")) as SettingsRow | undefined;
  }

  async orgTimezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }
}
