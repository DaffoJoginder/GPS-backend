import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { LocationSource } from "../tracking.model.js";

export interface LiveRow {
  vehicle_id: string;
  registration_number: string;
  site_id: string | null;
  site_name: string | null;
  device_id: string | null;
  lat: number | null;
  lng: number | null;
  speed_kmph: number | null;
  heading: number | null;
  ignition_fix: boolean | null;
  movement_state: "MOVING" | "IDLE" | "STOPPED" | null;
  location_source: LocationSource | null;
  accuracy_m: number | null;
  recorded_at: Date | null;
  online: boolean | null;
  last_seen_at: Date | null;
  ignition_status: boolean | null;
  battery_percent: number | null;
  battery_voltage: number | null;
  external_power: boolean | null;
  gsm_signal: number | null;
  trip_id: string | null;
  route_id: string | null;
  route_code: string | null;
  route_name: string | null;
  reached: number | null;
  total: number | null;
  next_stop_name: string | null;
}

export interface TrackRow {
  lat: number;
  lng: number;
  recorded_at: Date;
  speed_kmph: number | null;
  source: LocationSource;
}

export interface StopEventRow {
  trip_id: string;
  stop_id: string;
  stop_name: string;
  sequence: number;
  status: "PENDING" | "ARRIVED" | "DEPARTED" | "SKIPPED";
  scheduled_at: Date;
  arrived_at: Date | null;
  departed_at: Date | null;
  delay_seconds: number | null;
  lat: number;
  lng: number;
}

/** Hard cap on raw points read for one history request (a week at 5 s ≈ 120k). */
export const MAX_TRACK_POINTS = 150_000;

/**
 * Reads for the live tracking API and the realtime room checks. Every method
 * takes the caller's orgId and filters by it.
 */
export class TrackingRepository {
  constructor(private readonly db: Knex) {}

  /**
   * Live rows for the organisation's vehicles. `siteIds` null = every
   * vehicle (incl. site-less ones); otherwise only vehicles at those sites.
   * `vehicleIds` restricts further (own vehicles).
   */
  async liveRows(
    orgId: string,
    filter: {
      siteIds: string[] | null;
      vehicleIds?: string[];
      vehicleId?: string;
    },
  ): Promise<LiveRow[]> {
    const q = this.db(`${Tables.VEHICLES} as v`)
      .leftJoin(`${Tables.SITES} as s`, "s.id", "v.site_id")
      .leftJoin(`${Tables.VEHICLE_LIVE_STATUS} as l`, "l.vehicle_id", "v.id")
      .leftJoin(`${Tables.VEHICLE_DEVICES} as vd`, (join) =>
        join.on("vd.vehicle_id", "v.id").andOnNull("vd.removed_at"),
      )
      .leftJoin(`${Tables.DEVICE_STATUS} as ds`, "ds.device_id", "vd.device_id")
      .joinRaw(
        `LEFT JOIN LATERAL (
           SELECT t.id AS trip_id, t.route_id, r.code AS route_code, r.name AS route_name,
             (SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id AND e.status <> 'PENDING') AS reached,
             (SELECT count(*)::int FROM ${Tables.TRIP_STOP_EVENTS} e WHERE e.trip_id = t.id) AS total,
             (SELECT st.name FROM ${Tables.TRIP_STOP_EVENTS} e JOIN ${Tables.STOPS} st ON st.id = e.stop_id
               WHERE e.trip_id = t.id AND e.status IN ('PENDING', 'ARRIVED') ORDER BY e.sequence LIMIT 1) AS next_stop_name
           FROM ${Tables.TRIPS} t JOIN ${Tables.ROUTES} r ON r.id = t.route_id
           WHERE t.vehicle_id = v.id AND t.organization_id = v.organization_id AND t.status = 'IN_PROGRESS'
           ORDER BY t.started_at DESC NULLS LAST LIMIT 1) AS trip ON true`,
      )
      .where("v.organization_id", orgId)
      .whereNull("v.deleted_at")
      .orderByRaw("lower(v.registration_number)")
      .select(
        "v.id as vehicle_id",
        "v.registration_number",
        "v.site_id",
        "s.name as site_name",
        "vd.device_id",
        "l.lat",
        "l.lng",
        "l.speed_kmph",
        "l.heading",
        "l.ignition as ignition_fix",
        "l.movement_state",
        "l.location_source",
        "l.accuracy_m",
        "l.recorded_at",
        "ds.online",
        "ds.last_seen_at",
        "ds.ignition as ignition_status",
        "ds.battery_percent",
        "ds.battery_voltage",
        "ds.external_power",
        "ds.gsm_signal",
        "trip.trip_id",
        "trip.route_id",
        "trip.route_code",
        "trip.route_name",
        "trip.reached",
        "trip.total",
        "trip.next_stop_name",
      );
    if (filter.siteIds) q.whereIn("v.site_id", filter.siteIds);
    if (filter.vehicleIds) q.whereIn("v.id", filter.vehicleIds);
    if (filter.vehicleId) q.where("v.id", filter.vehicleId);
    return (await q) as LiveRow[];
  }

  /**
   * Vehicles a `tracking.live.own` holder may follow right now: those of a
   * running trip they crew, those they're assigned to today (vehicle_staff),
   * and those of a running trip on a route a child of theirs rides today.
   */
  async ownVehicleIds(
    orgId: string,
    userId: string,
    today: string,
  ): Promise<string[]> {
    const result = (await this.db.raw(
      `SELECT t.vehicle_id AS id FROM ${Tables.TRIPS} t
         JOIN ${Tables.STAFF_PROFILES} sp ON sp.organization_id = t.organization_id
           AND sp.id IN (t.driver_staff_id, t.attendant_staff_id)
        WHERE t.organization_id = :orgId AND t.status = 'IN_PROGRESS'
          AND t.vehicle_id IS NOT NULL AND sp.user_id = :userId
       UNION
       SELECT vs.vehicle_id FROM ${Tables.VEHICLE_STAFF} vs
         JOIN ${Tables.STAFF_PROFILES} sp ON sp.id = vs.staff_id AND sp.organization_id = vs.organization_id
        WHERE vs.organization_id = :orgId AND sp.user_id = :userId AND sp.status = 'ACTIVE'
          AND vs.valid_from <= CAST(:today AS date) AND (vs.valid_to IS NULL OR vs.valid_to >= CAST(:today AS date))
       UNION
       SELECT t.vehicle_id FROM ${Tables.TRIPS} t
        WHERE t.organization_id = :orgId AND t.status = 'IN_PROGRESS' AND t.vehicle_id IS NOT NULL
          AND t.route_id IN (${GUARDIAN_ROUTES})`,
      { orgId, userId, today },
    )) as { rows: { id: string }[] };
    return result.rows.map((row) => row.id);
  }

  /** Whether the user crews, or has a child riding, a running trip on this route. */
  async ownsRunningRoute(
    orgId: string,
    userId: string,
    routeId: string,
    today: string,
  ): Promise<boolean> {
    const result = (await this.db.raw(
      `SELECT 1 FROM ${Tables.TRIPS} t
        WHERE t.organization_id = :orgId AND t.route_id = :routeId AND t.status = 'IN_PROGRESS'
          AND (EXISTS (SELECT 1 FROM ${Tables.STAFF_PROFILES} sp
                        WHERE sp.organization_id = t.organization_id
                          AND sp.id IN (t.driver_staff_id, t.attendant_staff_id)
                          AND sp.user_id = :userId)
               OR t.route_id IN (${GUARDIAN_ROUTES}))
        LIMIT 1`,
      { orgId, userId, routeId, today },
    )) as { rows: unknown[] };
    return result.rows.length > 0;
  }

  async vehicleRef(
    orgId: string,
    vehicleId: string,
  ): Promise<{ id: string; site_id: string | null } | undefined> {
    return (await this.db(Tables.VEHICLES)
      .where({ organization_id: orgId, id: vehicleId })
      .whereNull("deleted_at")
      .first("id", "site_id")) as
      { id: string; site_id: string | null } | undefined;
  }

  async routeRef(
    orgId: string,
    routeId: string,
  ): Promise<{ id: string; site_id: string } | undefined> {
    return (await this.db(Tables.ROUTES)
      .where({ organization_id: orgId, id: routeId })
      .first("id", "site_id")) as { id: string; site_id: string } | undefined;
  }

  async siteExists(orgId: string, siteId: string): Promise<boolean> {
    return Boolean(
      await this.db(Tables.SITES)
        .where({ organization_id: orgId, id: siteId })
        .whereNull("deleted_at")
        .first("id"),
    );
  }

  async tripRef(
    orgId: string,
    tripId: string,
  ): Promise<
    | {
        id: string;
        site_id: string;
        route_id: string;
        vehicle_id: string | null;
        status: string;
        started_at: Date | null;
        ended_at: Date | null;
        planned_start: Date;
        planned_end: Date;
      }
    | undefined
  > {
    return this.db(Tables.TRIPS)
      .where({ organization_id: orgId, id: tripId })
      .first(
        "id",
        "site_id",
        "route_id",
        "vehicle_id",
        "status",
        "started_at",
        "ended_at",
        "planned_start",
        "planned_end",
      );
  }

  async orgTimezone(orgId: string): Promise<string> {
    const row = (await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .first("timezone")) as { timezone: string } | undefined;
    return row?.timezone ?? "UTC";
  }

  /** Stored positions of a vehicle in [from, to], oldest first, capped. */
  async track(
    orgId: string,
    vehicleId: string,
    from: Date,
    to: Date,
  ): Promise<TrackRow[]> {
    return (await this.db(Tables.POSITIONS)
      .where({ organization_id: orgId, vehicle_id: vehicleId })
      .whereBetween("recorded_at", [from, to])
      .orderBy("recorded_at", "asc")
      .limit(MAX_TRACK_POINTS)
      .select(
        "lat",
        "lng",
        "recorded_at",
        "speed_kmph",
        "source",
      )) as TrackRow[];
  }

  /** Stop events of the vehicle's trips that were scheduled in [from, to]. */
  async stopEvents(
    orgId: string,
    filter: { vehicleId: string; from: Date; to: Date } | { tripId: string },
  ): Promise<StopEventRow[]> {
    const q = this.db(`${Tables.TRIP_STOP_EVENTS} as e`)
      .join(`${Tables.TRIPS} as t`, "t.id", "e.trip_id")
      .join(`${Tables.STOPS} as s`, "s.id", "e.stop_id")
      .where("e.organization_id", orgId)
      .orderBy([
        { column: "e.scheduled_at", order: "asc" },
        { column: "e.sequence", order: "asc" },
      ])
      .select(
        "e.trip_id",
        "e.stop_id",
        "s.name as stop_name",
        "e.sequence",
        "e.status",
        "e.scheduled_at",
        "e.arrived_at",
        "e.departed_at",
        "e.delay_seconds",
        "s.latitude as lat",
        "s.longitude as lng",
      );
    if ("tripId" in filter) {
      q.where("e.trip_id", filter.tripId);
    } else {
      q.where("t.vehicle_id", filter.vehicleId).whereBetween("e.scheduled_at", [
        filter.from,
        filter.to,
      ]);
    }
    return (await q) as StopEventRow[];
  }

  async dailyDistance(
    orgId: string,
    vehicleId: string,
    from: string,
    to: string,
  ): Promise<{ day: string; distance_m: number }[]> {
    return (await this.db(Tables.VEHICLE_DAILY_DISTANCE)
      .where({ organization_id: orgId, vehicle_id: vehicleId })
      .whereBetween("day", [from, to])
      .orderBy("day", "asc")
      .select("day", "distance_m")) as { day: string; distance_m: number }[];
  }
}

/** Routes a guardian's active riders use today (pick-up or drop leg). Needs :orgId, :userId, :today. */
const GUARDIAN_ROUTES = `
  SELECT unnest(ARRAY[pt.pickup_route_id, pt.drop_route_id])
    FROM ${Tables.PASSENGER_TRANSPORT} pt
    JOIN ${Tables.PASSENGER_GUARDIANS} pg ON pg.passenger_id = pt.passenger_id AND pg.organization_id = pt.organization_id
    JOIN ${Tables.PASSENGERS} p ON p.id = pt.passenger_id AND p.status = 'ACTIVE'
   WHERE pt.organization_id = :orgId AND pg.user_id = :userId
     AND pt.valid_from <= CAST(:today AS date) AND (pt.valid_to IS NULL OR pt.valid_to >= CAST(:today AS date))`;
