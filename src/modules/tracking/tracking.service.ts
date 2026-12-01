import {
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { TripAccess } from "../transport/index.js";
import { localDate } from "./lib/geo.js";
import { simplifyTrack } from "./lib/downsample.js";
import { liveState } from "./lib/movement.js";
import type {
  LiveRow,
  StopEventRow,
  TrackingRepository,
  TrackRow,
} from "./repository/tracking.repository.js";
import { TrackingAccess } from "./tracking-access.js";
import type {
  LiveVehicle,
  StopEventView,
  TrackPointView,
} from "./tracking.model.js";

const MAX_HISTORY_DAYS = 7;
const MAX_DISTANCE_DAYS = 31;
const DAY_MS = 86_400_000;

export class TrackingService {
  constructor(
    private readonly repo: TrackingRepository,
    private readonly access: TrackingAccess,
    private readonly trips: TripAccess,
    private readonly offlineSeconds: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The vehicles the actor may follow (optionally one site), with their live state. */
  async live(actor: Actor, siteId?: string): Promise<LiveVehicle[]> {
    const orgId = getActorOrgId(actor);
    let rows: LiveRow[];
    if (actor.grants.has("tracking.live")) {
      const sites = siteFilter(actor, "tracking.live");
      if (siteId && sites && !sites.includes(siteId)) {
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      }
      rows = await this.repo.liveRows(orgId, {
        siteIds: siteId ? [siteId] : sites,
      });
    } else {
      const own = await this.access.ownVehicleIds(actor, orgId);
      rows = own.length
        ? await this.repo.liveRows(orgId, {
            siteIds: siteId ? [siteId] : null,
            vehicleIds: own,
          })
        : [];
    }
    return rows.map((row) => this.toView(row));
  }

  async vehicleLive(actor: Actor, vehicleId: string): Promise<LiveVehicle> {
    const orgId = getActorOrgId(actor);
    const vehicle = await this.repo.vehicleRef(orgId, vehicleId);
    if (!vehicle)
      throw new HttpError(404, MessageKey.TRACKING_VEHICLE_NOT_FOUND);
    if (!(await this.access.canViewVehicle(actor, orgId, vehicle))) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
    const [row] = await this.repo.liveRows(orgId, { siteIds: null, vehicleId });
    return this.toView(row);
  }

  /** Stored track (downsampled) and stop events of a vehicle; at most 7 days. */
  async history(
    actor: Actor,
    vehicleId: string,
    fromIso: string,
    toIso: string,
  ) {
    const orgId = getActorOrgId(actor);
    await this.assertHistoryAccess(actor, orgId, vehicleId);
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (from >= to)
      throw new HttpError(400, MessageKey.TRACKING_HISTORY_RANGE_INVALID);
    if (to.getTime() - from.getTime() > MAX_HISTORY_DAYS * DAY_MS) {
      throw new HttpError(400, MessageKey.TRACKING_HISTORY_RANGE_TOO_LARGE, {
        maxDays: MAX_HISTORY_DAYS,
      });
    }
    const [track, events] = await Promise.all([
      this.repo.track(orgId, vehicleId, from, to),
      this.repo.stopEvents(orgId, { vehicleId, from, to }),
    ]);
    return {
      vehicleId,
      from: from.toISOString(),
      to: to.toISOString(),
      pointCount: track.length,
      points: toPoints(track),
      stopEvents: events.map(toStopEvent),
    };
  }

  /** Distance per org-local day; both ends default to today in the organisation's zone. */
  async distance(
    actor: Actor,
    vehicleId: string,
    query: { from?: string; to?: string },
  ) {
    const orgId = getActorOrgId(actor);
    await this.assertHistoryAccess(actor, orgId, vehicleId);
    const timezone = await this.repo.orgTimezone(orgId);
    const today = localDate(this.now(), timezone);
    const from = query.from ?? query.to ?? today;
    const to = query.to ?? (query.from ? query.from : today);
    const span = (Date.parse(to) - Date.parse(from)) / DAY_MS;
    if (Number.isNaN(span) || span < 0 || span >= MAX_DISTANCE_DAYS) {
      throw new HttpError(400, MessageKey.TRACKING_DATE_RANGE_INVALID, {
        maxDays: MAX_DISTANCE_DAYS,
      });
    }
    const rows = await this.repo.dailyDistance(orgId, vehicleId, from, to);
    const days = rows.map((row) => ({
      date: row.day,
      distanceM: Math.round(Number(row.distance_m)),
    }));
    return {
      vehicleId,
      timezone,
      days,
      totalM: days.reduce((sum, d) => sum + d.distanceM, 0),
    };
  }

  /**
   * A trip's driven track: `tracking.history` at the trip's site, or whoever
   * may view the trip (site staff with trip.view, its crew).
   */
  async tripTrack(actor: Actor, tripId: string) {
    const orgId = getActorOrgId(actor);
    const trip = await this.repo.tripRef(orgId, tripId);
    if (!trip) throw new HttpError(404, MessageKey.TRACKING_TRIP_NOT_FOUND);
    if (!TrackingAccess.reaches(actor, "tracking.history", trip.site_id)) {
      await this.trips.load(actor, tripId, "view");
    }
    const from = trip.started_at ?? trip.planned_start;
    const to =
      trip.ended_at ??
      (trip.status === "IN_PROGRESS" ? this.now() : trip.planned_end);
    const [track, events] = await Promise.all([
      trip.vehicle_id && from < to
        ? this.repo.track(orgId, trip.vehicle_id, from, to)
        : Promise.resolve([]),
      this.repo.stopEvents(orgId, { tripId }),
    ]);
    return {
      tripId,
      vehicleId: trip.vehicle_id,
      routeId: trip.route_id,
      status: trip.status,
      startedAt: trip.started_at?.toISOString() ?? null,
      endedAt: trip.ended_at?.toISOString() ?? null,
      points: toPoints(track),
      stopEvents: events.map(toStopEvent),
    };
  }

  private async assertHistoryAccess(
    actor: Actor,
    orgId: string,
    vehicleId: string,
  ) {
    const vehicle = await this.repo.vehicleRef(orgId, vehicleId);
    if (!vehicle)
      throw new HttpError(404, MessageKey.TRACKING_VEHICLE_NOT_FOUND);
    if (!TrackingAccess.reaches(actor, "tracking.history", vehicle.site_id)) {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
  }

  private toView(row: LiveRow): LiveVehicle {
    return toLiveVehicle(row, this.now(), this.offlineSeconds);
  }
}

function toPoints(track: TrackRow[]): TrackPointView[] {
  return simplifyTrack(
    track.map((row) => ({ ...row, recordedAt: new Date(row.recorded_at) })),
  ).map((p) => ({
    lat: p.lat,
    lng: p.lng,
    recordedAt: p.recordedAt.toISOString(),
    speedKmph: p.speed_kmph,
    source: p.source,
  }));
}

function toStopEvent(row: StopEventRow): StopEventView {
  const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
  return {
    tripId: row.trip_id,
    stopId: row.stop_id,
    stopName: row.stop_name,
    sequence: row.sequence,
    status: row.status,
    scheduledAt: new Date(row.scheduled_at).toISOString(),
    arrivedAt: iso(row.arrived_at),
    departedAt: iso(row.departed_at),
    delaySeconds: row.delay_seconds,
    lat: row.lat,
    lng: row.lng,
  };
}

/** A live row as the API shows it (OFFLINE derived from the last-seen time). */
export function toLiveVehicle(
  row: LiveRow,
  now: Date,
  offlineSeconds: number,
): LiveVehicle {
  const lastSeen = row.last_seen_at ? new Date(row.last_seen_at) : null;
  const state = liveState({
    stored: row.movement_state,
    online: row.online,
    lastSeenAt:
      lastSeen ?? (row.recorded_at ? new Date(row.recorded_at) : null),
    now,
    offlineSeconds,
  });
  return {
    vehicleId: row.vehicle_id,
    registrationNumber: row.registration_number,
    siteId: row.site_id,
    siteName: row.site_name,
    hasDevice: row.device_id !== null,
    position:
      row.lat !== null && row.lng !== null && row.recorded_at
        ? {
            lat: row.lat,
            lng: row.lng,
            speedKmph: row.speed_kmph,
            heading: row.heading,
            recordedAt: new Date(row.recorded_at).toISOString(),
            source: row.location_source ?? "GPS",
            accuracyM: row.accuracy_m,
          }
        : null,
    movementState: state,
    online: state !== "OFFLINE" && state !== "NO_DATA",
    lastSeenAt: lastSeen?.toISOString() ?? null,
    ignition: row.ignition_status ?? row.ignition_fix,
    batteryPercent: row.battery_percent,
    batteryVoltage: row.battery_voltage,
    externalPower: row.external_power,
    gsmSignal: row.gsm_signal,
    trip: row.trip_id
      ? {
          id: row.trip_id,
          routeId: row.route_id!,
          routeCode: row.route_code!,
          routeName: row.route_name!,
          reached: row.reached ?? 0,
          total: row.total ?? 0,
          nextStopName: row.next_stop_name,
        }
      : null,
  };
}
