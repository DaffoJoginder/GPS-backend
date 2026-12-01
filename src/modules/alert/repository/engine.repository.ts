import type { Knex } from "knex";
import type { DeviceAlarm } from "../../tracking/index.js";
import type { AlertRow, AlertRuleRow } from "../alert.model.js";
import type { OverspeedState } from "../engine.js";
import { Tables } from "../../../core/db/index.js";

export interface VehicleContext {
  vehicle_id: string;
  site_id: string | null;
  registration_number: string;
  site_name: string | null;
  trip_id: string | null;
  route_id: string | null;
  route_code: string | null;
  lat: number | null;
  lng: number | null;
}

export interface OverspeedContext {
  vehicle_id: string;
  site_id: string | null;
  state: OverspeedState | null;
  rules: AlertRuleRow[];
  org_settings: unknown;
  site_settings: unknown;
}

export interface OfflineCandidate {
  organization_id: string;
  vehicle_id: string;
  site_id: string | null;
  last_seen_at: Date;
  lat: number | null;
  lng: number | null;
  trip_id: string | null;
  route_id: string | null;
}

const RULES_FOR = (type: string, vehicle: string) =>
  `COALESCE((SELECT json_agg(ar) FROM ${Tables.ALERT_RULES} ar
     WHERE ar.organization_id = ${vehicle}.organization_id AND ar.type = '${type}'
       AND (ar.site_id IS NULL OR ar.site_id = ${vehicle}.site_id)), '[]'::json)`;

/**
 * The engine's reads and writes outside the alerts table: vehicles, their
 * running trip and live position, overspeed state, offline candidates and
 * stored device alarms. The engine isn't acting for a user; every query
 * names the organisation it learned from the device/vehicle.
 */
export class EngineRepository {
  constructor(private readonly db: Knex) {}

  /** A vehicle with its site, running trip and last position (for a new alert). */
  async vehicleContext(
    orgId: string,
    vehicleId: string,
  ): Promise<VehicleContext | undefined> {
    const result = (await this.db.raw(
      `SELECT v.id AS vehicle_id, v.site_id, v.registration_number, s.name AS site_name,
              t.id AS trip_id, t.route_id, r.code AS route_code, l.lat, l.lng
         FROM ${Tables.VEHICLES} v
         LEFT JOIN ${Tables.SITES} s ON s.id = v.site_id
         LEFT JOIN LATERAL (SELECT id, route_id FROM ${Tables.TRIPS}
                             WHERE organization_id = v.organization_id AND vehicle_id = v.id AND status = 'IN_PROGRESS'
                             ORDER BY started_at DESC NULLS LAST LIMIT 1) t ON true
         LEFT JOIN ${Tables.ROUTES} r ON r.id = t.route_id
         LEFT JOIN ${Tables.VEHICLE_LIVE_STATUS} l ON l.vehicle_id = v.id
        WHERE v.organization_id = :orgId AND v.id = :vehicleId AND v.deleted_at IS NULL`,
      { orgId, vehicleId },
    )) as { rows: VehicleContext[] };
    return result.rows[0];
  }

  /** Overspeed inputs for a batch of vehicles in one query: state, rules, settings. */
  async overspeedContexts(
    orgId: string,
    vehicleIds: string[],
  ): Promise<OverspeedContext[]> {
    if (vehicleIds.length === 0) return [];
    const result = (await this.db.raw(
      `SELECT v.id AS vehicle_id, v.site_id,
              CASE WHEN st.vehicle_id IS NULL THEN NULL ELSE json_build_object(
                'lastFixAt', st.last_fix_at, 'since', st.overspeed_since,
                'peakKmph', st.overspeed_peak_kmph, 'alerted', st.overspeed_alerted) END AS state,
              ${RULES_FOR("OVERSPEED", "v")} AS rules,
              o.default_settings AS org_settings, s.settings AS site_settings
         FROM ${Tables.VEHICLES} v
         JOIN ${Tables.ORGANIZATIONS} o ON o.id = v.organization_id
         LEFT JOIN ${Tables.SITES} s ON s.id = v.site_id
         LEFT JOIN ${Tables.VEHICLE_ALERT_STATE} st ON st.vehicle_id = v.id
        WHERE v.organization_id = ? AND v.id = ANY(?::uuid[])`,
      [orgId, vehicleIds],
    )) as {
      rows: (Omit<OverspeedContext, "state"> & {
        state: Record<string, unknown> | null;
      })[];
    };
    return result.rows.map((row) => ({
      ...row,
      state: row.state
        ? {
            lastFixAt: row.state.lastFixAt
              ? new Date(row.state.lastFixAt as string)
              : null,
            since: row.state.since ? new Date(row.state.since as string) : null,
            peakKmph:
              row.state.peakKmph == null ? null : Number(row.state.peakKmph),
            alerted: Boolean(row.state.alerted),
          }
        : null,
    }));
  }

  /**
   * Writes the overspeed state only if nobody moved it since it was read
   * (compare-and-set on last_fix_at), so two replicas evaluating the same
   * vehicle can't both trigger. Returns whether it was written.
   */
  async saveOverspeedState(
    orgId: string,
    vehicleId: string,
    previousLastFixAt: Date | null,
    next: OverspeedState,
  ): Promise<boolean> {
    const result = (await this.db.raw(
      `INSERT INTO ${Tables.VEHICLE_ALERT_STATE} AS st (vehicle_id, organization_id, last_fix_at, overspeed_since, overspeed_peak_kmph, overspeed_alerted)
       VALUES (:vehicleId, :orgId, :lastFixAt, :since, :peak, :alerted)
       ON CONFLICT (vehicle_id) DO UPDATE SET
         last_fix_at = EXCLUDED.last_fix_at, overspeed_since = EXCLUDED.overspeed_since,
         overspeed_peak_kmph = EXCLUDED.overspeed_peak_kmph, overspeed_alerted = EXCLUDED.overspeed_alerted,
         updated_at = now()
       WHERE st.last_fix_at IS NOT DISTINCT FROM CAST(:previous AS timestamptz)
       RETURNING vehicle_id`,
      {
        vehicleId,
        orgId,
        lastFixAt: next.lastFixAt,
        since: next.since,
        peak: next.peakKmph,
        alerted: next.alerted,
        previous: previousLastFixAt,
      } as Record<string, Knex.Value>,
    )) as { rows: unknown[] };
    return result.rows.length > 0;
  }

  /** The alert rules of a type that apply to a vehicle's site. */
  async rulesForVehicle(
    orgId: string,
    vehicleId: string,
    type: string,
  ): Promise<{ site_id: string | null; rules: AlertRuleRow[] } | undefined> {
    const result = (await this.db.raw(
      `SELECT v.site_id, ${RULES_FOR(type, "v")} AS rules
         FROM ${Tables.VEHICLES} v WHERE v.organization_id = ? AND v.id = ?`,
      [orgId, vehicleId],
    )) as { rows: { site_id: string | null; rules: AlertRuleRow[] }[] };
    return result.rows[0];
  }

  /**
   * Installed trackers of live vehicles silent past their (site → org →
   * default) offline duration, but not longer than `maxAgeHours`, without
   * an unresolved offline alert or one for the same silence. One indexed
   * range scan over device_status.last_seen_at for every organisation.
   */
  async offlineCandidates(
    defaultSeconds: number,
    minSeconds: number,
    maxAgeHours: number,
    limit: number,
  ): Promise<OfflineCandidate[]> {
    const result = (await this.db.raw(
      `SELECT v.organization_id, v.id AS vehicle_id, v.site_id, ds.last_seen_at, l.lat, l.lng,
              t.id AS trip_id, t.route_id
         FROM ${Tables.DEVICE_STATUS} ds
         JOIN ${Tables.VEHICLE_DEVICES} vd ON vd.device_id = ds.device_id AND vd.removed_at IS NULL
         JOIN ${Tables.VEHICLES} v ON v.id = vd.vehicle_id AND v.organization_id = vd.organization_id
              AND v.deleted_at IS NULL AND v.status = 'ACTIVE'
         LEFT JOIN LATERAL (
           SELECT ar.enabled, ar.duration_seconds FROM ${Tables.ALERT_RULES} ar
            WHERE ar.organization_id = v.organization_id AND ar.type = 'DEVICE_OFFLINE'
              AND (ar.site_id IS NULL OR ar.site_id = v.site_id)
            ORDER BY ar.site_id IS NULL LIMIT 1) rule ON true
         LEFT JOIN ${Tables.VEHICLE_LIVE_STATUS} l ON l.vehicle_id = v.id
         LEFT JOIN LATERAL (SELECT id, route_id FROM ${Tables.TRIPS}
                             WHERE organization_id = v.organization_id AND vehicle_id = v.id AND status = 'IN_PROGRESS'
                             LIMIT 1) t ON true
        WHERE ds.last_seen_at < now() - make_interval(secs => :minSeconds)
          AND ds.last_seen_at > now() - make_interval(hours => :maxAgeHours)
          AND ds.last_seen_at < now() - make_interval(secs => COALESCE(rule.duration_seconds, :defaultSeconds))
          AND COALESCE(rule.enabled, true)
          AND NOT EXISTS (
            SELECT 1 FROM ${Tables.ALERTS} a
             WHERE a.vehicle_id = v.id AND a.type = 'DEVICE_OFFLINE'
               AND (a.status <> 'RESOLVED'
                    OR a.dedupe_key = 'offline:' || v.id || ':' || (extract(epoch FROM ds.last_seen_at) * 1000)::bigint))
        ORDER BY ds.last_seen_at
        LIMIT :limit`,
      { defaultSeconds, minSeconds, maxAgeHours, limit },
    )) as { rows: OfflineCandidate[] };
    return result.rows;
  }

  /** Resolves offline alerts whose tracker was heard from after the silence began. */
  async resolveOfflineRecovered(): Promise<AlertRow[]> {
    const result = (await this.db.raw(
      `UPDATE ${Tables.ALERTS} a SET status = 'RESOLVED', resolved_at = now(), auto_resolved = true
        WHERE a.type = 'DEVICE_OFFLINE' AND a.status <> 'RESOLVED'
          AND EXISTS (
            SELECT 1 FROM ${Tables.VEHICLE_DEVICES} vd JOIN ${Tables.DEVICE_STATUS} ds ON ds.device_id = vd.device_id
             WHERE vd.vehicle_id = a.vehicle_id AND vd.removed_at IS NULL
               AND ds.last_seen_at > CAST(a.data->>'lastSeenAt' AS timestamptz))
        RETURNING a.*`,
    )) as { rows: AlertRow[] };
    return result.rows;
  }

  /** Stored alarms the sink never finished (a crash between insert and alert), oldest first. */
  async unprocessedAlarms(
    olderThanSeconds: number,
    limit: number,
  ): Promise<DeviceAlarm[]> {
    const result = (await this.db.raw(
      `SELECT * FROM ${Tables.DEVICE_ALARMS}
        WHERE processed_at IS NULL AND received_at < now() - make_interval(secs => ?)
        ORDER BY received_at LIMIT ?`,
      [olderThanSeconds, limit],
    )) as { rows: DeviceAlarm[] };
    return result.rows;
  }

  async markAlarmProcessed(orgId: string, alarmId: string): Promise<void> {
    await this.db.raw(
      `UPDATE ${Tables.DEVICE_ALARMS} SET processed_at = now() WHERE organization_id = ? AND id = ? AND processed_at IS NULL`,
      [orgId, alarmId],
    );
  }

  /** Runs `work` only if no other instance holds `key` (one sweeper at a time). */
  async exclusively(
    key: string,
    work: (repo: EngineRepository, trx: Knex) => Promise<void>,
  ): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      const result = (await trx.raw(
        "SELECT pg_try_advisory_xact_lock(hashtextextended(?, 8)) AS ok",
        [key],
      )) as { rows: { ok: boolean }[] };
      if (!result.rows[0]?.ok) return false;
      await work(new EngineRepository(trx), trx);
      return true;
    });
  }

  // --- field SOS ---------------------------------------------------------------

  async vehicleRef(
    orgId: string,
    vehicleId: string,
  ): Promise<{ id: string; site_id: string | null } | undefined> {
    const result = (await this.db.raw(
      `SELECT id, site_id FROM ${Tables.VEHICLES} WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
      [orgId, vehicleId],
    )) as { rows: { id: string; site_id: string | null }[] };
    return result.rows[0];
  }

  async tripRef(
    orgId: string,
    tripId: string,
    userId: string,
  ): Promise<
    | {
        id: string;
        site_id: string;
        vehicle_id: string | null;
        status: string;
        crew: boolean;
      }
    | undefined
  > {
    const result = (await this.db.raw(
      `SELECT t.id, t.site_id, t.vehicle_id, t.status,
              EXISTS (SELECT 1 FROM ${Tables.STAFF_PROFILES} sp WHERE sp.organization_id = t.organization_id
                        AND sp.id IN (t.driver_staff_id, t.attendant_staff_id) AND sp.user_id = :userId) AS crew
         FROM ${Tables.TRIPS} t WHERE t.organization_id = :orgId AND t.id = :tripId`,
      { orgId, tripId, userId },
    )) as {
      rows: {
        id: string;
        site_id: string;
        vehicle_id: string | null;
        status: string;
        crew: boolean;
      }[];
    };
    return result.rows[0];
  }

  /**
   * Vehicles the user crews: running trips first (driver/attendant), then
   * today's vehicle assignments (vehicle_staff), in that order.
   */
  async crewVehicleIds(
    orgId: string,
    userId: string,
    today: string,
  ): Promise<string[]> {
    const result = (await this.db.raw(
      `SELECT vehicle_id AS id, 0 AS rank FROM ${Tables.TRIPS} t
         JOIN ${Tables.STAFF_PROFILES} sp ON sp.organization_id = t.organization_id
              AND sp.id IN (t.driver_staff_id, t.attendant_staff_id)
        WHERE t.organization_id = :orgId AND t.status = 'IN_PROGRESS' AND t.vehicle_id IS NOT NULL AND sp.user_id = :userId
       UNION ALL
       SELECT vs.vehicle_id, 1 FROM ${Tables.VEHICLE_STAFF} vs
         JOIN ${Tables.STAFF_PROFILES} sp ON sp.id = vs.staff_id AND sp.organization_id = vs.organization_id
        WHERE vs.organization_id = :orgId AND sp.user_id = :userId AND sp.status = 'ACTIVE'
          AND vs.valid_from <= CAST(:today AS date) AND (vs.valid_to IS NULL OR vs.valid_to >= CAST(:today AS date))
       ORDER BY rank`,
      { orgId, userId, today },
    )) as { rows: { id: string }[] };
    return [...new Set(result.rows.map((r) => r.id))];
  }

  async orgTimezone(orgId: string): Promise<string> {
    const result = (await this.db.raw(
      `SELECT timezone FROM ${Tables.ORGANIZATIONS} WHERE id = ?`,
      [orgId],
    )) as { rows: { timezone: string | null }[] };
    return result.rows[0]?.timezone ?? "UTC";
  }

  async siteExists(orgId: string, siteId: string): Promise<boolean> {
    const result = (await this.db.raw(
      `SELECT 1 FROM ${Tables.SITES} WHERE organization_id = ? AND id = ? AND deleted_at IS NULL`,
      [orgId, siteId],
    )) as { rows: unknown[] };
    return result.rows.length > 0;
  }
}
