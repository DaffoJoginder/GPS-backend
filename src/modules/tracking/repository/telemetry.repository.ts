import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type {
  DeviceAlarm,
  DeviceStatusPatch,
  DeviceStatusRow,
  DeviceTarget,
  LiveStatusRow,
  PositionRow,
  RunningTrip,
  RunningTripStop,
} from "../tracking.model.js";

const POSITION_CHUNK = 500;

/**
 * device_status rows for a touchSeen batch, sorted by device id (the upsert's
 * conflict key). Postgres locks the conflicting rows in insert order, so a
 * fixed order means two worker replicas touching overlapping devices take
 * their row locks in the same order and can't deadlock.
 */
export function touchSeenRows(
  seen: Map<string, Date>,
): { device_id: string; last_seen_at: Date; online: true }[] {
  return [...seen]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([device_id, at]) => ({ device_id, last_seen_at: at, online: true }));
}

/**
 * Everything the telemetry worker reads and writes. The worker isn't acting
 * for a user: it learns the organisation from the device (enrichment), and
 * every write below names that organisation or a row reached through it.
 */
export class TelemetryRepository {
  constructor(private readonly db: Knex) {}

  /** IMEI → device, its organisation, the vehicle of its open install (one query for a batch). */
  async resolveImeis(imeis: string[]): Promise<DeviceTarget[]> {
    if (imeis.length === 0) return [];
    const rows = (await this.db(`${Tables.DEVICES} as d`)
      .leftJoin(`${Tables.ORGANIZATIONS} as o`, "o.id", "d.organization_id")
      .leftJoin(`${Tables.VEHICLE_DEVICES} as vd`, (join) =>
        join.on("vd.device_id", "d.id").andOnNull("vd.removed_at"),
      )
      .leftJoin(`${Tables.VEHICLES} as v`, (join) =>
        join
          .on("v.id", "vd.vehicle_id")
          .andOn("v.organization_id", "d.organization_id")
          .andOnNull("v.deleted_at"),
      )
      .whereIn("d.imei", imeis)
      .select(
        "d.imei",
        "d.id as device_id",
        "d.status",
        "d.organization_id",
        "o.timezone",
        "v.id as vehicle_id",
        "v.site_id",
        "v.registration_number",
      )) as {
      imei: string;
      device_id: string;
      status: string;
      organization_id: string | null;
      timezone: string | null;
      vehicle_id: string | null;
      site_id: string | null;
      registration_number: string | null;
    }[];
    return rows.map((row) => {
      const owned = row.status === "ALLOCATED" || row.status === "INSTALLED";
      return {
        imei: row.imei,
        deviceId: row.device_id,
        orgId: owned ? row.organization_id : null,
        vehicleId: owned ? row.vehicle_id : null,
        siteId: owned ? row.site_id : null,
        registrationNumber: owned ? row.registration_number : null,
        timezone: row.timezone ?? "UTC",
      };
    });
  }

  /** Batched, idempotent insert: a redelivered fix hits the (device_id, recorded_at) key. */
  async insertPositions(rows: PositionRow[]): Promise<void> {
    for (let i = 0; i < rows.length; i += POSITION_CHUNK) {
      await this.db(Tables.POSITIONS)
        .insert(rows.slice(i, i + POSITION_CHUNK))
        .onConflict(["device_id", "recorded_at"])
        .ignore();
    }
  }

  /** Records that devices were heard from (server time), creating their status row. */
  async touchSeen(seen: Map<string, Date>): Promise<void> {
    if (seen.size === 0) return;
    const rows = touchSeenRows(seen);
    const ds = Tables.DEVICE_STATUS;
    // A message newer than the last status event means the device is back online.
    await this.db(ds)
      .insert(rows)
      .onConflict("device_id")
      .merge({
        last_seen_at: this.db.raw(
          `GREATEST(${ds}.last_seen_at, EXCLUDED.last_seen_at)`,
        ),
        online: this.db.raw(
          `CASE WHEN ${ds}.status_at IS NULL OR EXCLUDED.last_seen_at > ${ds}.status_at THEN true ELSE ${ds}.online END`,
        ),
        updated_at: this.db.fn.now(),
      });
  }

  /**
   * Applies a gps.status.v1 event unless a newer one was applied already.
   * An offline event older than the last message heard keeps the device
   * online. Fields the event doesn't carry keep their value.
   */
  async applyStatus(
    deviceId: string,
    patch: DeviceStatusPatch,
  ): Promise<DeviceStatusRow | undefined> {
    const ds = Tables.DEVICE_STATUS;
    const set = (column: string, value: unknown) =>
      value === undefined ? `${ds}.${column}` : `EXCLUDED.${column}`;
    const values = {
      device_id: deviceId,
      online: patch.online,
      last_seen_at: patch.statusAt,
      status_at: patch.statusAt,
      status_reason: patch.reason,
      ignition: patch.ignition ?? null,
      battery_voltage: patch.batteryVoltage ?? null,
      battery_percent:
        patch.batteryPercent === undefined
          ? null
          : Math.round(patch.batteryPercent),
      external_voltage: patch.externalVoltage ?? null,
      external_power: patch.externalPower ?? null,
      gsm_signal:
        patch.gsmSignal === undefined ? null : Math.round(patch.gsmSignal),
      fuel_cut: patch.fuelCut ?? null,
      armed: patch.armed ?? null,
      iccid: patch.iccid ?? null,
      imsi: patch.imsi ?? null,
    };
    const optional: [string, unknown][] = [
      ["ignition", patch.ignition],
      ["battery_voltage", patch.batteryVoltage],
      ["battery_percent", patch.batteryPercent],
      ["external_voltage", patch.externalVoltage],
      ["external_power", patch.externalPower],
      ["gsm_signal", patch.gsmSignal],
      ["fuel_cut", patch.fuelCut],
      ["armed", patch.armed],
      ["iccid", patch.iccid],
      ["imsi", patch.imsi],
    ];
    const result = (await this.db.raw(
      `INSERT INTO ${ds} (${Object.keys(values).join(", ")})
       VALUES (${Object.keys(values)
         .map(() => "?")
         .join(", ")})
       ON CONFLICT (device_id) DO UPDATE SET
         online = CASE WHEN NOT EXCLUDED.online AND ${ds}.last_seen_at > EXCLUDED.status_at
                       THEN ${ds}.online ELSE EXCLUDED.online END,
         last_seen_at = GREATEST(${ds}.last_seen_at, EXCLUDED.last_seen_at),
         status_at = EXCLUDED.status_at,
         status_reason = EXCLUDED.status_reason,
         ${optional.map(([column, value]) => `${column} = ${set(column, value)}`).join(",\n         ")},
         updated_at = now()
       WHERE ${ds}.status_at IS NULL OR ${ds}.status_at <= EXCLUDED.status_at
       RETURNING *`,
      Object.values(values) as Knex.Value[],
    )) as { rows: DeviceStatusRow[] };
    return result.rows[0];
  }

  /** Marks online devices silent since `cutoff` offline; returns them with their vehicle. */
  async sweepOffline(cutoff: Date): Promise<
    {
      device_id: string;
      last_seen_at: Date;
      vehicle_id: string | null;
      organization_id: string | null;
      site_id: string | null;
    }[]
  > {
    const result = (await this.db.raw(
      `WITH swept AS (
         UPDATE ${Tables.DEVICE_STATUS} SET online = false, status_reason = 'SILENT', status_at = now(), updated_at = now()
         WHERE online AND last_seen_at < ?
         RETURNING device_id, last_seen_at)
       SELECT s.device_id, s.last_seen_at, v.id AS vehicle_id, v.organization_id, v.site_id
       FROM swept s
       LEFT JOIN ${Tables.VEHICLE_DEVICES} vd ON vd.device_id = s.device_id AND vd.removed_at IS NULL
       LEFT JOIN ${Tables.VEHICLES} v ON v.id = vd.vehicle_id AND v.deleted_at IS NULL`,
      [cutoff],
    )) as {
      rows: {
        device_id: string;
        last_seen_at: Date;
        vehicle_id: string | null;
        organization_id: string | null;
        site_id: string | null;
      }[];
    };
    return result.rows;
  }

  /**
   * Serialises everything that touches one vehicle's live state for the rest
   * of the transaction (all worker replicas), then reads that state and the
   * vehicle's running trip with its stops — one round trip after the lock.
   */
  async lockAndReadVehicle(
    orgId: string,
    vehicleId: string,
  ): Promise<{ live: LiveStatusRow | null; trip: RunningTrip | null }> {
    await this.db.raw("SELECT pg_advisory_xact_lock(hashtextextended(?, 7))", [
      vehicleId,
    ]);
    const result = (await this.db.raw(
      `SELECT
         (SELECT row_to_json(l) FROM ${Tables.VEHICLE_LIVE_STATUS} l
           WHERE l.vehicle_id = :vehicleId AND l.organization_id = :orgId) AS live,
         (SELECT json_build_object(
             'id', t.id, 'route_id', t.route_id, 'route_code', r.code, 'route_name', r.name,
             'site_id', t.site_id, 'trip_date', t.trip_date, 'started_at', t.started_at,
             'stops', COALESCE((
               SELECT json_agg(json_build_object(
                 'id', e.id, 'stop_id', e.stop_id, 'sequence', e.sequence, 'name', s.name,
                 'latitude', s.latitude, 'longitude', s.longitude, 'radius_meters', s.radius_meters,
                 'scheduled_at', e.scheduled_at, 'status', e.status,
                 'dwell_started_at', e.dwell_started_at, 'arrived_at', e.arrived_at,
                 'departed_at', e.departed_at, 'delay_seconds', e.delay_seconds) ORDER BY e.sequence)
               FROM ${Tables.TRIP_STOP_EVENTS} e JOIN ${Tables.STOPS} s ON s.id = e.stop_id
               WHERE e.trip_id = t.id), CAST('[]' AS json)))
           FROM ${Tables.TRIPS} t JOIN ${Tables.ROUTES} r ON r.id = t.route_id
           WHERE t.vehicle_id = :vehicleId AND t.organization_id = :orgId AND t.status = 'IN_PROGRESS'
           ORDER BY t.started_at DESC NULLS LAST LIMIT 1) AS trip`,
      { vehicleId, orgId },
    )) as {
      rows: {
        live: Record<string, unknown> | null;
        trip: Record<string, unknown> | null;
      }[];
    };
    const row = result.rows[0];
    return {
      live: row?.live ? toLive(row.live) : null,
      trip: row?.trip ? toTrip(row.trip) : null,
    };
  }

  /**
   * Writes a vehicle's live state and adds distance per local day, in one
   * statement. `guard` keeps it monotonic even if a caller forgot the lock:
   * GPS only replaces an older GPS fix; LBS only replaces an older location
   * whose last GPS fix is older than `lbsFreshSeconds`.
   */
  async writeLive(
    row: LiveStatusRow,
    distance: Map<string, number>,
    guard: { kind: "GPS" } | { kind: "LBS"; lbsFreshSeconds: number },
  ): Promise<boolean> {
    const columns = Object.keys(row);
    const liveTable = Tables.VEHICLE_LIVE_STATUS;
    const dailyTable = Tables.VEHICLE_DAILY_DISTANCE;
    const where =
      guard.kind === "GPS"
        ? `${liveTable}.gps_recorded_at IS NULL OR ${liveTable}.gps_recorded_at < EXCLUDED.gps_recorded_at`
        : `${liveTable}.recorded_at < EXCLUDED.recorded_at AND (${liveTable}.gps_recorded_at IS NULL OR ${liveTable}.gps_recorded_at < EXCLUDED.recorded_at - make_interval(secs => ${Number(guard.lbsFreshSeconds)}))`;
    const updates = columns
      .filter((c) => c !== "vehicle_id" && c !== "organization_id")
      .map((c) =>
        c === "gps_recorded_at"
          ? `gps_recorded_at = COALESCE(EXCLUDED.gps_recorded_at, ${liveTable}.gps_recorded_at)`
          : `${c} = EXCLUDED.${c}`,
      );
    const days = [...distance].filter(([, m]) => m > 0);
    const bindings: Knex.Value[] = Object.values(row) as Knex.Value[];
    let sql = `WITH live AS (
        INSERT INTO ${liveTable} (${columns.join(", ")}, updated_at)
        VALUES (${columns.map(() => "?").join(", ")}, now())
        ON CONFLICT (vehicle_id) DO UPDATE SET ${updates.join(", ")}, updated_at = now()
        WHERE ${where}
        RETURNING vehicle_id, organization_id)`;
    if (days.length > 0) {
      sql += `, distance AS (
        INSERT INTO ${dailyTable} (vehicle_id, organization_id, day, distance_m)
        SELECT live.vehicle_id, live.organization_id, d.day, d.m
        FROM live CROSS JOIN (VALUES ${days.map(() => "(?::date, ?::double precision)").join(", ")}) AS d(day, m)
        ON CONFLICT (vehicle_id, day) DO UPDATE
          SET distance_m = ${dailyTable}.distance_m + EXCLUDED.distance_m, updated_at = now())`;
      for (const [day, m] of days) bindings.push(day, m);
    }
    sql += " SELECT count(*)::int AS n FROM live";
    const result = (await this.db.raw(sql, bindings)) as {
      rows: { n: number }[];
    };
    return (result.rows[0]?.n ?? 0) > 0;
  }

  async updateStopEvents(
    orgId: string,
    stops: RunningTripStop[],
  ): Promise<void> {
    for (const stop of stops) {
      await this.db(Tables.TRIP_STOP_EVENTS)
        .where({ id: stop.id, organization_id: orgId })
        .update({
          status: stop.status,
          dwell_started_at: stop.dwell_started_at,
          arrived_at: stop.arrived_at,
          departed_at: stop.departed_at,
          delay_seconds: stop.delay_seconds,
        });
    }
  }

  /**
   * Stores an alarm once; a redelivery returns undefined. Without a position
   * in the packet, the vehicle's live position is used.
   */
  async insertAlarm(
    alarm: Omit<DeviceAlarm, "id" | "received_at" | "processed_at">,
  ): Promise<DeviceAlarm | undefined> {
    const result = (await this.db.raw(
      `INSERT INTO ${Tables.DEVICE_ALARMS} (organization_id, device_id, vehicle_id, protocol, alarm_code, alarm_name, device_time, server_time, lat, lng)
       SELECT CAST(:organization_id AS uuid), CAST(:device_id AS uuid), CAST(:vehicle_id AS uuid), :protocol, :alarm_code, :alarm_name, CAST(:device_time AS timestamptz), CAST(:server_time AS timestamptz),
              CASE WHEN CAST(:lat AS double precision) IS NULL THEN l.lat ELSE CAST(:lat AS double precision) END,
              CASE WHEN CAST(:lat AS double precision) IS NULL THEN l.lng ELSE CAST(:lng AS double precision) END
       FROM (SELECT 1) AS one
       LEFT JOIN ${Tables.VEHICLE_LIVE_STATUS} l ON l.vehicle_id = CAST(:vehicle_id AS uuid) AND l.organization_id = CAST(:organization_id AS uuid)
       ON CONFLICT (device_id, device_time, alarm_code) DO NOTHING
       RETURNING *`,
      { ...alarm } as Record<string, Knex.Value>,
    )) as { rows: DeviceAlarm[] };
    return result.rows[0];
  }

  /**
   * Creates the monthly positions partitions from this month to
   * `monthsAhead` months ahead (one instance at a time). Fails for a month
   * whose rows already sit in the DEFAULT partition; the caller logs it.
   */
  async ensurePartitions(monthsAhead: number): Promise<void> {
    await this.db.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtextextended('positions_partitions', 7))",
      );
      await trx.raw(
        `DO $$
         DECLARE m date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
         BEGIN
           FOR i IN 0..${Math.max(0, Math.floor(monthsAhead))} LOOP
             EXECUTE format(
               'CREATE TABLE IF NOT EXISTS %I PARTITION OF ${Tables.POSITIONS} FOR VALUES FROM (%L) TO (%L)',
               'positions_' || to_char(m + make_interval(months => i), 'YYYYMM'),
               (m + make_interval(months => i))::timestamp AT TIME ZONE 'UTC',
               (m + make_interval(months => i + 1))::timestamp AT TIME ZONE 'UTC');
           END LOOP;
         END $$`,
      );
    });
  }

  /**
   * Retention: drops monthly `positions_YYYYMM` partitions whose month ends
   * before the first day of (current UTC month − `months`). Only attached
   * partitions of `positions` named by the worker's scheme qualify, so the
   * DEFAULT partition and the current/next months are never touched. Takes
   * the same lock as `ensurePartitions`, so it can't race a creation; call
   * it inside a transaction. Returns the dropped partition names.
   */
  async dropPartitionsOlderThan(
    months: number,
    now: Date = new Date(),
  ): Promise<string[]> {
    const keep = Math.max(1, Math.floor(months));
    const cutoff = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - keep, 1),
    );
    const cutoffKey =
      cutoff.getUTCFullYear() * 100 + (cutoff.getUTCMonth() + 1);
    await this.db.raw(
      "SELECT pg_advisory_xact_lock(hashtextextended('positions_partitions', 7))",
    );
    const { rows } = (await this.db.raw(
      `SELECT c.relname AS name
         FROM pg_inherits i
         JOIN pg_class c ON c.oid = i.inhrelid
         JOIN pg_class p ON p.oid = i.inhparent
        WHERE p.relname = ? AND p.relnamespace = c.relnamespace
          AND p.relnamespace = to_regnamespace(current_schema())
          AND c.relname ~ '^positions_[0-9]{6}$'
        ORDER BY c.relname`,
      [Tables.POSITIONS],
    )) as { rows: { name: string }[] };
    const dropped: string[] = [];
    for (const { name } of rows) {
      const key = Number(name.slice("positions_".length));
      if (key >= cutoffKey) continue;
      await this.db.raw("DROP TABLE IF EXISTS ??", [name]);
      dropped.push(name);
    }
    return dropped;
  }

  /**
   * Runs `work` in a transaction with a repository bound to it; `trx` is
   * handed on for ports that write in the same transaction (domain events).
   */
  transaction<T>(
    work: (repo: TelemetryRepository, trx: Knex) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((trx) =>
      work(new TelemetryRepository(trx), trx),
    );
  }

  /** Runs `work` only if no other instance holds `key` (skips otherwise). */
  async exclusively(
    key: string,
    work: (repo: TelemetryRepository) => Promise<void>,
  ): Promise<boolean> {
    return this.db.transaction(async (trx) => {
      const result = (await trx.raw(
        "SELECT pg_try_advisory_xact_lock(hashtextextended(?, 7)) AS ok",
        [key],
      )) as { rows: { ok: boolean }[] };
      if (!result.rows[0]?.ok) return false;
      await work(new TelemetryRepository(trx));
      return true;
    });
  }
}

const date = (value: unknown) =>
  value == null ? null : new Date(value as string);

function toLive(raw: Record<string, unknown>): LiveStatusRow {
  return {
    vehicle_id: raw.vehicle_id as string,
    organization_id: raw.organization_id as string,
    device_id: (raw.device_id as string | null) ?? null,
    lat: Number(raw.lat),
    lng: Number(raw.lng),
    speed_kmph: raw.speed_kmph == null ? null : Number(raw.speed_kmph),
    heading: raw.heading == null ? null : Number(raw.heading),
    satellites: raw.satellites == null ? null : Number(raw.satellites),
    ignition: (raw.ignition as boolean | null) ?? null,
    movement_state: raw.movement_state as LiveStatusRow["movement_state"],
    location_source: raw.location_source as LiveStatusRow["location_source"],
    accuracy_m: raw.accuracy_m == null ? null : Number(raw.accuracy_m),
    recorded_at: date(raw.recorded_at)!,
    gps_recorded_at: date(raw.gps_recorded_at),
    trip_id: (raw.trip_id as string | null) ?? null,
    route_id: (raw.route_id as string | null) ?? null,
  };
}

function toTrip(raw: Record<string, unknown>): RunningTrip {
  return {
    id: raw.id as string,
    route_id: raw.route_id as string,
    route_code: raw.route_code as string,
    route_name: raw.route_name as string,
    site_id: raw.site_id as string,
    trip_date: raw.trip_date as string,
    started_at: date(raw.started_at),
    stops: ((raw.stops as Record<string, unknown>[]) ?? []).map((s) => ({
      id: s.id as string,
      stop_id: s.stop_id as string,
      sequence: Number(s.sequence),
      name: s.name as string,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      radius_meters: Number(s.radius_meters),
      scheduled_at: date(s.scheduled_at)!,
      status: s.status as RunningTripStop["status"],
      dwell_started_at: date(s.dwell_started_at),
      arrived_at: date(s.arrived_at),
      departed_at: date(s.departed_at),
      delay_seconds: s.delay_seconds == null ? null : Number(s.delay_seconds),
    })),
  };
}
