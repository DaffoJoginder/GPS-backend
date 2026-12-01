import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { liveStateSql } from "../../tracking/index.js";

/** null = every site of the organisation; otherwise only rows of these sites. */
type Sites = string[] | null;

export interface FleetCounts {
  total: number;
  moving: number;
  idle: number;
  stopped: number;
  offline: number;
  no_data: number;
  without_device: number;
}

export interface ActiveTripRow {
  id: string;
  route_code: string;
  route_name: string;
  registration_number: string | null;
  started_at: Date | null;
  reached: number;
  total: number;
}

export interface RecentAlertRow {
  id: string;
  type: string;
  severity: string;
  status: string;
  registration_number: string | null;
  triggered_at: Date;
}

/**
 * The dashboard's aggregate reads: one grouped query per tile, each on
 * indexed organisation/site/day columns, instead of loading rows and
 * counting in the process (the old dashboard did one query per vehicle).
 */
export class DashboardRepository {
  constructor(private readonly db: Knex) {}

  private siteClause(
    column: string,
    sites: Sites,
  ): [string, Knex.RawBinding[]] {
    return sites ? [` AND ${column} = ANY(?::uuid[])`, [sites]] : ["", []];
  }

  async timezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }

  async fleet(
    orgId: string,
    sites: Sites,
    now: Date,
    offlineSeconds: number,
  ): Promise<FleetCounts> {
    const [clause, params] = this.siteClause("v.site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT count(*)::int AS total,
         count(*) FILTER (WHERE state = 'MOVING')::int AS moving,
         count(*) FILTER (WHERE state = 'IDLE')::int AS idle,
         count(*) FILTER (WHERE state = 'STOPPED')::int AS stopped,
         count(*) FILTER (WHERE state = 'OFFLINE')::int AS offline,
         count(*) FILTER (WHERE state = 'NO_DATA')::int AS no_data,
         count(*) FILTER (WHERE device_id IS NULL)::int AS without_device
       FROM (
         SELECT vd.device_id, ${liveStateSql("l", "ds")} AS state
         FROM ${Tables.VEHICLES} v
         LEFT JOIN ${Tables.VEHICLE_LIVE_STATUS} l ON l.vehicle_id = v.id
         LEFT JOIN ${Tables.VEHICLE_DEVICES} vd ON vd.vehicle_id = v.id AND vd.removed_at IS NULL
         LEFT JOIN ${Tables.DEVICE_STATUS} ds ON ds.device_id = vd.device_id
         WHERE v.organization_id = ? AND v.deleted_at IS NULL${clause}
       ) x`,
      [now, offlineSeconds, orgId, ...params],
    );
    return rows[0] as FleetCounts;
  }

  async tripsByStatus(
    orgId: string,
    sites: Sites,
    day: string,
  ): Promise<Record<string, number>> {
    const [clause, params] = this.siteClause("site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT status, count(*)::int AS n FROM ${Tables.TRIPS}
       WHERE organization_id = ? AND trip_date = ?${clause}
       GROUP BY status`,
      [orgId, day, ...params],
    );
    return Object.fromEntries(
      (rows as { status: string; n: number }[]).map((r) => [r.status, r.n]),
    );
  }

  /** Riders marked per event on the day's trips (one mark per rider, trip and event). */
  async attendanceByEvent(
    orgId: string,
    sites: Sites,
    day: string,
  ): Promise<Record<string, number>> {
    const [clause, params] = this.siteClause("t.site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT a.event, count(*)::int AS n
       FROM ${Tables.TRIP_ATTENDANCE} a
       JOIN ${Tables.TRIPS} t ON t.id = a.trip_id AND t.organization_id = a.organization_id
       WHERE t.organization_id = ? AND t.trip_date = ?${clause}
       GROUP BY a.event`,
      [orgId, day, ...params],
    );
    return Object.fromEntries(
      (rows as { event: string; n: number }[]).map((r) => [r.event, r.n]),
    );
  }

  /** Unresolved alerts by severity, plus how many were raised since `since`. */
  async alerts(
    orgId: string,
    sites: Sites,
    since: Date,
  ): Promise<{ open: Record<string, number>; raised: number }> {
    const [clause, params] = this.siteClause("site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT severity,
         count(*) FILTER (WHERE status <> 'RESOLVED')::int AS open,
         count(*) FILTER (WHERE created_at >= ?)::int AS raised
       FROM ${Tables.ALERTS}
       WHERE organization_id = ? AND (status <> 'RESOLVED' OR created_at >= ?)${clause}
       GROUP BY severity`,
      [since, orgId, since, ...params],
    );
    const list = rows as { severity: string; open: number; raised: number }[];
    return {
      open: Object.fromEntries(list.map((r) => [r.severity, r.open])),
      raised: list.reduce((sum, r) => sum + r.raised, 0),
    };
  }

  async distanceMeters(
    orgId: string,
    sites: Sites,
    day: string,
  ): Promise<number> {
    const [clause, params] = this.siteClause("v.site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT COALESCE(sum(d.distance_m), 0)::float AS meters
       FROM ${Tables.VEHICLE_DAILY_DISTANCE} d
       JOIN ${Tables.VEHICLES} v ON v.id = d.vehicle_id
       WHERE v.organization_id = ? AND d.day = ?${clause}`,
      [orgId, day, ...params],
    );
    return Number(rows[0]?.meters ?? 0);
  }

  async activeTrips(
    orgId: string,
    sites: Sites,
    limit: number,
  ): Promise<ActiveTripRow[]> {
    const [clause, params] = this.siteClause("t.site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT t.id, r.code AS route_code, r.name AS route_name,
         v.registration_number, t.started_at,
         (SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id AND e.status <> 'PENDING') AS reached,
         (SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id) AS total
       FROM ${Tables.TRIPS} t
       JOIN ${Tables.ROUTES} r ON r.id = t.route_id
       LEFT JOIN ${Tables.VEHICLES} v ON v.id = t.vehicle_id
       WHERE t.organization_id = ? AND t.status = 'IN_PROGRESS'${clause}
       ORDER BY t.started_at DESC NULLS LAST, t.id
       LIMIT ?`,
      [orgId, ...params, limit],
    );
    return rows as ActiveTripRow[];
  }

  async recentAlerts(
    orgId: string,
    sites: Sites,
    limit: number,
  ): Promise<RecentAlertRow[]> {
    const [clause, params] = this.siteClause("a.site_id", sites);
    const { rows } = await this.db.raw(
      `SELECT a.id, a.type, a.severity, a.status, v.registration_number, a.triggered_at
       FROM ${Tables.ALERTS} a
       LEFT JOIN ${Tables.VEHICLES} v ON v.id = a.vehicle_id
       WHERE a.organization_id = ? AND a.status <> 'RESOLVED'${clause}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ?`,
      [orgId, ...params, limit],
    );
    return rows as RecentAlertRow[];
  }
}
