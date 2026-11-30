import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { FieldStopRow, FieldTripRow } from "../field.model.js";

/**
 * Reads for the field app. Every query takes the caller's orgId and filters
 * by it; crew membership goes through staff_profiles.user_id (the account a
 * driver/attendant profile is linked to).
 */
export class FieldRepository {
  constructor(private readonly db: Knex) {}

  private trips(orgId: string, userId: string): Knex.QueryBuilder {
    const reached = `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id AND e.status <> 'PENDING')`;
    const total = `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id)`;
    return this.db(`${Tables.TRIPS} as t`)
      .join(`${Tables.ROUTES} as r`, (j) =>
        j
          .on("r.id", "t.route_id")
          .andOn("r.organization_id", "t.organization_id"),
      )
      .join(`${Tables.SITES} as s`, (j) =>
        j
          .on("s.id", "t.site_id")
          .andOn("s.organization_id", "t.organization_id"),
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
      .leftJoin(`${Tables.STAFF_PROFILES} as asp`, (j) =>
        j
          .on("asp.id", "t.attendant_staff_id")
          .andOn("asp.organization_id", "t.organization_id"),
      )
      .where("t.organization_id", orgId)
      .select(
        "t.id",
        "t.organization_id",
        "t.site_id",
        "s.name as site_name",
        "t.route_id",
        "r.code as route_code",
        "r.name as route_name",
        "r.direction",
        "t.trip_date",
        "t.status",
        "t.vehicle_id",
        "v.registration_number",
        "dsp.name as driver_name",
        "asp.name as attendant_name",
        "t.planned_start",
        "t.planned_end",
        "t.started_at",
        "t.ended_at",
        "t.note",
        this.db.raw(
          `CASE WHEN dsp.user_id = ? THEN 'DRIVER' WHEN asp.user_id = ? THEN 'ATTENDANT' END AS crew_role`,
          [userId, userId],
        ),
        this.db.raw(`${reached} AS reached`),
        this.db.raw(`${total} AS total`),
      );
  }

  /**
   * The trips the user crews on `date`, plus any of theirs still running from
   * an earlier day (a trip that ran past midnight), by planned start.
   */
  async crewTrips(
    orgId: string,
    userId: string,
    date: string,
  ): Promise<FieldTripRow[]> {
    return (await this.trips(orgId, userId)
      .where((q) =>
        q.where("dsp.user_id", userId).orWhere("asp.user_id", userId),
      )
      .where((q) =>
        q
          .where("t.trip_date", date)
          .orWhere((r) =>
            r.where("t.status", "IN_PROGRESS").where("t.trip_date", "<", date),
          ),
      )
      .orderBy([
        { column: "t.planned_start", order: "asc" },
        { column: "t.id", order: "asc" },
      ])) as FieldTripRow[];
  }

  /** One trip of the organisation, with the user's crew role on it (null when not crew). */
  async trip(
    orgId: string,
    userId: string,
    tripId: string,
  ): Promise<FieldTripRow | undefined> {
    return (await this.trips(orgId, userId).where("t.id", tripId).first()) as
      FieldTripRow | undefined;
  }

  async stops(orgId: string, tripId: string): Promise<FieldStopRow[]> {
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
        "e.scheduled_at",
        "e.arrived_at",
        "e.departed_at",
        "e.status",
      )) as FieldStopRow[];
  }

  async orgTimezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }
}
