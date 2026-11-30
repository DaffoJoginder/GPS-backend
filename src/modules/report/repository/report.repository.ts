import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { liveStateSql } from "../../tracking/index.js";
import type { ReportCode } from "../report.catalogue.js";
import type { ReportContext } from "../report.model.js";

type Row = Record<string, unknown>;

/**
 * One parameterised query per report. Every query starts from the
 * organisation, applies the site scope (SITE grants only see rows of their
 * sites; rows without a site are org-wide data) and the validated filters,
 * and has a total order so pages and exports are stable. Column aliases are
 * the catalogue's column keys.
 */
export class ReportRepository {
  constructor(private readonly db: Knex) {}

  async timezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }

  private sites(q: Knex.QueryBuilder, column: string, ctx: ReportContext) {
    if (ctx.sites) q.whereIn(column, ctx.sites);
  }

  private dayRange(q: Knex.QueryBuilder, column: string, ctx: ReportContext) {
    q.whereBetween(column, [ctx.params.from!, ctx.params.to!]);
  }

  private instantRange(
    q: Knex.QueryBuilder,
    column: string,
    ctx: ReportContext,
  ) {
    q.where(column, ">=", ctx.fromAt!).where(column, "<", ctx.toAt!);
  }

  /** The ordered query of a report (no paging). */
  query(code: ReportCode, ctx: ReportContext): Knex.QueryBuilder {
    switch (code) {
      case "TRIP_SUMMARY":
        return this.tripSummary(ctx);
      case "ATTENDANCE":
        return this.attendance(ctx);
      case "DISTANCE":
        return this.distance(ctx);
      case "ALERTS":
        return this.alerts(ctx, false);
      case "OVERSPEED":
        return this.alerts(ctx, true);
      case "DEVICE_HEALTH":
        return this.deviceHealth(ctx);
    }
  }

  async count(code: ReportCode, ctx: ReportContext): Promise<number> {
    const inner = this.query(code, ctx).clearOrder();
    const [{ count }] = (await this.db
      .from(inner.as("r"))
      .count({ count: "*" })) as { count: string }[];
    return Number(count);
  }

  async page(
    code: ReportCode,
    ctx: ReportContext,
    limit: number,
    offset: number,
  ): Promise<Row[]> {
    return (await this.query(code, ctx).limit(limit).offset(offset)) as Row[];
  }

  private tripSummary(ctx: ReportContext): Knex.QueryBuilder {
    const { db } = this;
    const q = db(`${Tables.TRIPS} as t`)
      .join(`${Tables.ROUTES} as r`, "r.id", "t.route_id")
      .join(`${Tables.SITES} as s`, "s.id", "t.site_id")
      .leftJoin(`${Tables.VEHICLES} as v`, "v.id", "t.vehicle_id")
      .leftJoin(`${Tables.STAFF_PROFILES} as sp`, "sp.id", "t.driver_staff_id")
      .where("t.organization_id", ctx.orgId)
      .select(
        "t.trip_date as tripDate",
        "s.name as siteName",
        "r.code as routeCode",
        "r.name as routeName",
        "v.registration_number as vehicleRegistration",
        "sp.name as driverName",
        "t.status as status",
        "t.planned_start as plannedStart",
        "t.started_at as startedAt",
        "t.ended_at as endedAt",
        db.raw(
          `CASE WHEN t.started_at IS NULL THEN NULL
             ELSE round(extract(epoch FROM (t.started_at - t.planned_start)) / 60)::int END AS "startDelayMinutes"`,
        ),
        db.raw(
          `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id AND e.status <> 'PENDING') AS "stopsReached"`,
        ),
        db.raw(
          `(SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id) AS "stopsTotal"`,
        ),
      )
      .orderBy([
        { column: "t.trip_date" },
        { column: "t.planned_start" },
        { column: "t.id" },
      ]);
    this.dayRange(q, "t.trip_date", ctx);
    this.sites(q, "t.site_id", ctx);
    if (ctx.params.siteId) q.where("t.site_id", ctx.params.siteId);
    if (ctx.params.routeId) q.where("t.route_id", ctx.params.routeId);
    if (ctx.params.vehicleId) q.where("t.vehicle_id", ctx.params.vehicleId);
    return q;
  }

  private attendance(ctx: ReportContext): Knex.QueryBuilder {
    const { db } = this;
    const q = db(`${Tables.TRIP_ATTENDANCE} as a`)
      .join(`${Tables.TRIPS} as t`, (j) =>
        j
          .on("t.id", "a.trip_id")
          .andOn("t.organization_id", "a.organization_id"),
      )
      .join(`${Tables.ROUTES} as r`, "r.id", "t.route_id")
      .join(`${Tables.PASSENGERS} as p`, "p.id", "a.passenger_id")
      .leftJoin(`${Tables.STOPS} as st`, "st.id", "a.stop_id")
      .where("a.organization_id", ctx.orgId)
      .select(
        "t.trip_date as tripDate",
        "r.code as routeCode",
        db.raw(
          `trim(p.first_name || ' ' || COALESCE(p.last_name, '')) AS "passengerName"`,
        ),
        "p.external_id as externalId",
        "st.name as stopName",
        "a.event as event",
        "a.marked_at as markedAt",
      )
      .orderBy([
        { column: "t.trip_date" },
        { column: "r.code" },
        { column: "a.marked_at" },
        { column: "a.id" },
      ]);
    this.dayRange(q, "t.trip_date", ctx);
    this.sites(q, "t.site_id", ctx);
    if (ctx.params.siteId) q.where("t.site_id", ctx.params.siteId);
    if (ctx.params.routeId) q.where("t.route_id", ctx.params.routeId);
    return q;
  }

  private distance(ctx: ReportContext): Knex.QueryBuilder {
    const { db } = this;
    const q = db(`${Tables.VEHICLE_DAILY_DISTANCE} as d`)
      .join(`${Tables.VEHICLES} as v`, "v.id", "d.vehicle_id")
      .leftJoin(`${Tables.SITES} as s`, "s.id", "v.site_id")
      .where("v.organization_id", ctx.orgId)
      .select(
        "d.day as day",
        "v.registration_number as vehicleRegistration",
        "s.name as siteName",
        db.raw(
          `round((d.distance_m / 1000)::numeric, 2)::float AS "distanceKm"`,
        ),
      )
      .orderBy([
        { column: "d.day" },
        { column: "v.registration_number" },
        { column: "v.id" },
      ]);
    this.dayRange(q, "d.day", ctx);
    this.sites(q, "v.site_id", ctx);
    if (ctx.params.siteId) q.where("v.site_id", ctx.params.siteId);
    if (ctx.params.vehicleId) q.where("v.id", ctx.params.vehicleId);
    return q;
  }

  private alerts(ctx: ReportContext, overspeed: boolean): Knex.QueryBuilder {
    const { db } = this;
    const q = db(`${Tables.ALERTS} as a`)
      .join(`${Tables.VEHICLES} as v`, "v.id", "a.vehicle_id")
      .leftJoin(`${Tables.SITES} as s`, "s.id", "a.site_id")
      .where("a.organization_id", ctx.orgId)
      .orderBy([{ column: "a.created_at" }, { column: "a.id" }]);
    if (overspeed) {
      q.where("a.type", "OVERSPEED")
        .leftJoin(`${Tables.ROUTES} as r`, "r.id", "a.route_id")
        .select(
          "a.triggered_at as triggeredAt",
          "v.registration_number as vehicleRegistration",
          "s.name as siteName",
          "r.code as routeCode",
          db.raw(`(a.data->>'peakKmph')::float AS "peakSpeedKmph"`),
          db.raw(`(a.data->>'limitKmph')::float AS "limitKmph"`),
          "a.status as status",
        );
    } else {
      q.select(
        "a.triggered_at as triggeredAt",
        "a.type as type",
        "a.severity as severity",
        "a.status as status",
        "v.registration_number as vehicleRegistration",
        "s.name as siteName",
        "a.occurrences as occurrences",
        "a.acknowledged_at as acknowledgedAt",
        "a.resolved_at as resolvedAt",
      );
      if (ctx.params.type) q.where("a.type", ctx.params.type);
      if (ctx.params.status) q.where("a.status", ctx.params.status);
    }
    this.instantRange(q, "a.created_at", ctx);
    this.sites(q, "a.site_id", ctx);
    if (ctx.params.siteId) q.where("a.site_id", ctx.params.siteId);
    if (ctx.params.vehicleId) q.where("a.vehicle_id", ctx.params.vehicleId);
    return q;
  }

  private deviceHealth(ctx: ReportContext): Knex.QueryBuilder {
    const { db } = this;
    const q = db(`${Tables.VEHICLES} as v`)
      .join(`${Tables.VEHICLE_DEVICES} as vd`, (j) =>
        j.on("vd.vehicle_id", "v.id").andOnNull("vd.removed_at"),
      )
      .join(`${Tables.DEVICES} as dev`, "dev.id", "vd.device_id")
      .leftJoin(`${Tables.DEVICE_STATUS} as ds`, "ds.device_id", "vd.device_id")
      .leftJoin(`${Tables.VEHICLE_LIVE_STATUS} as l`, "l.vehicle_id", "v.id")
      .leftJoin(`${Tables.SITES} as s`, "s.id", "v.site_id")
      .where("v.organization_id", ctx.orgId)
      .whereNull("v.deleted_at")
      .select(
        "v.registration_number as vehicleRegistration",
        "s.name as siteName",
        "dev.imei as imei",
        db.raw(`${liveStateSql("l", "ds")} AS state`, [
          ctx.now,
          ctx.offlineSeconds,
        ]),
        db.raw(`COALESCE(ds.last_seen_at, l.recorded_at) AS "lastSeenAt"`),
        "ds.battery_percent as batteryPercent",
        "ds.external_power as externalPower",
        "ds.gsm_signal as gsmSignal",
        db.raw(
          `(SELECT count(*)::int FROM ${Tables.ALERTS} oa WHERE oa.vehicle_id = v.id
             AND oa.organization_id = v.organization_id AND oa.status <> 'RESOLVED') AS "openAlerts"`,
        ),
      )
      .orderBy([{ column: "v.registration_number" }, { column: "v.id" }]);
    this.sites(q, "v.site_id", ctx);
    if (ctx.params.siteId) q.where("v.site_id", ctx.params.siteId);
    return q;
  }
}
