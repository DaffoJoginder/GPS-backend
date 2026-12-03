import type { Logger } from "pino";
import type { TelemetryConfig } from "../../../config.js";
import type {
  RealtimeEvent,
  RealtimePublisher,
} from "../../../core/realtime/index.js";
import {
  StreamGroup,
  type Redis,
  type RedisKeys,
  type StreamMessage,
} from "../../../core/redis/index.js";
import {
  domainEvent,
  type DomainEvent,
  type EventPublisher,
} from "../../../core/events/index.js";
import { haversineMeters, localDate } from "../lib/geo.js";
import {
  classifyMovement,
  noiseReason,
  type Fix,
  type MovementState,
} from "../lib/movement.js";
import {
  applyFix,
  progressOf,
  type TrackedStop,
} from "../lib/stop-detection.js";
import type { TelemetryRepository } from "../repository/telemetry.repository.js";
import type {
  DeviceTarget,
  LiveStatusRow,
  PositionRow,
  RunningTrip,
  RunningTripStop,
} from "../tracking.model.js";
import { DeviceCache } from "./device-cache.js";
import {
  alarmEventSchema,
  lbsEventSchema,
  parseEvent,
  positionEventSchema,
  statusEventSchema,
  type PositionEvent,
} from "./events.js";
import type {
  DeviceAlarmSink,
  LbsLocator,
  ObservedStatus,
  TelemetryObserver,
  VehicleFixes,
} from "./ports.js";

const DEAD_LETTER_MAXLEN = 100_000;
const BLOCK_MS = 1_000;
const RECLAIM_EVERY_MS = 15_000;
const SWEEP_EVERY_MS = 30_000;
const PARTITIONS_EVERY_MS = 6 * 60 * 60_000;
const PARTITION_MONTHS_AHEAD = 2;
const MAX_BACKOFF_MS = 30_000;
/** Vehicles of one batch processed at once (each holds a pooled connection). */
const VEHICLE_CONCURRENCY = 4;

type StreamKind = "positions" | "status" | "alarms" | "lbs";

export interface TelemetryWorkerDeps {
  repo: TelemetryRepository;
  /** Creates a Valkey connection; each blocking reader gets its own. */
  connect: () => Redis;
  keys: RedisKeys;
  publisher: RealtimePublisher;
  config: TelemetryConfig;
  logger: Logger;
  alarmSink: DeviceAlarmSink;
  lbsLocator: LbsLocator;
  observer: TelemetryObserver;
  /** `trip.stop.arrived` / `trip.stop.departed`, written in the vehicle's transaction. */
  events: EventPublisher;
  now?: () => Date;
}

/** Counters for logs and tests. */
export interface TelemetryStats {
  stored: number;
  liveUpdates: number;
  unknownDevice: number;
  notInstalled: number;
  noise: number;
  stale: number;
  tooOld: number;
  clockCorrected: number;
  deadLettered: number;
  alarms: number;
  statuses: number;
  lbsLocated: number;
  lbsSkipped: number;
}

interface FixInput {
  message: StreamMessage;
  event: PositionEvent;
  target: DeviceTarget;
  row: PositionRow;
}

interface VehicleOutcome {
  /** Fixes rejected as GPS jumps: not stored. */
  rejected: Set<FixInput>;
  events: RealtimeEvent[];
  trip: { id: string; route_id: string } | null;
}

/**
 * Consumes the gateway's Valkey streams through one consumer group per
 * stream (shared by every replica), at least once:
 *
 * - a message is acknowledged only after what it caused is durable in
 *   Postgres; a failure leaves it pending, `reclaim` retries it after
 *   `reclaimIdleMs` (also when a replica died holding it) and after
 *   `maxDeliveries` it moves to `<stream>.dead`; malformed events are
 *   dead-lettered at once;
 * - every write is idempotent (positions keyed by device + time, alarms by
 *   device + time + code, live state only moves forward), so a redelivery
 *   changes nothing;
 * - per-vehicle ordering across replicas: a batch's fixes are grouped by
 *   vehicle and applied in time order inside one transaction holding the
 *   vehicle's advisory lock, and live state only accepts a fix newer than
 *   the last GPS fix — so a late or reclaimed fix is stored for history but
 *   never moves the vehicle backwards;
 * - a device time too far ahead of the gateway clock is replaced by the
 *   gateway time (flagged `time_corrected`), so one bad clock can't freeze
 *   the vehicle (review: future deviceTime froze live tracking);
 * - historical (device-buffered) fixes are stored but never drive live
 *   state; backlog the worker catches up on drives live state but isn't
 *   pushed to sockets, and is never stamped OFFLINE;
 * - an LBS estimate never replaces a GPS fix younger than lbsGpsFreshSeconds.
 */
export class TelemetryWorker {
  readonly stats: TelemetryStats = {
    stored: 0,
    liveUpdates: 0,
    unknownDevice: 0,
    notInstalled: 0,
    noise: 0,
    stale: 0,
    tooOld: 0,
    clockCorrected: 0,
    deadLettered: 0,
    alarms: 0,
    statuses: 0,
    lbsLocated: 0,
    lbsSkipped: 0,
  };
  readonly devices: DeviceCache;
  private readonly groups: Record<StreamKind, StreamGroup>;
  private readonly connections: Redis[] = [];
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly loops: Promise<void>[] = [];
  private invalidations: Redis | null = null;
  private running = false;
  /**
   * Consecutive failed batches per stream, and when that stream may be
   * reclaimed again. Kept per stream, so one poisoned stream neither backs
   * off the others nor gets reset by their healthy batches.
   */
  private readonly failures: Record<StreamKind, number> = {
    positions: 0,
    status: 0,
    alarms: 0,
    lbs: 0,
  };
  private readonly retryAt: Record<StreamKind, number> = {
    positions: 0,
    status: 0,
    alarms: 0,
    lbs: 0,
  };
  private readonly now: () => Date;

  constructor(private readonly deps: TelemetryWorkerDeps) {
    this.now = deps.now ?? (() => new Date());
    this.devices = new DeviceCache((imeis) => deps.repo.resolveImeis(imeis));
    const control = this.connection();
    const group = (stream: string) =>
      new StreamGroup(control, {
        stream,
        group: deps.config.group,
        consumer: deps.config.consumer,
        deadLetterStream: `${stream}.dead`,
        deadLetterMaxLen: DEAD_LETTER_MAXLEN,
      });
    const { streams } = deps.config;
    this.groups = {
      positions: group(streams.positions),
      status: group(streams.status),
      alarms: group(streams.alarms),
      lbs: group(streams.lbs),
    };
  }

  /** Creates the groups and partitions, then starts reading every stream. */
  async start(): Promise<void> {
    for (const group of Object.values(this.groups)) await group.ensureGroup();
    await this.ensurePartitions();
    this.invalidations = this.connection();
    this.invalidations.on("message", (_channel: string, imei: string) =>
      this.devices.invalidate(imei),
    );
    await this.invalidations.subscribe(this.deps.keys.directoryChannel);

    this.running = true;
    for (const kind of Object.keys(this.groups) as StreamKind[]) {
      this.loops.push(this.readLoop(kind));
    }
    this.every(RECLAIM_EVERY_MS, () => this.reclaim());
    this.every(SWEEP_EVERY_MS, () => this.sweepOffline());
    this.every(PARTITIONS_EVERY_MS, () => this.ensurePartitions());
    this.deps.logger.info(
      { group: this.deps.config.group, consumer: this.deps.config.consumer },
      "telemetry worker started",
    );
  }

  /** Stops reading; messages in flight stay pending and are reclaimed later. */
  async stop(): Promise<void> {
    this.running = false;
    for (const timer of this.timers) clearInterval(timer);
    await Promise.allSettled(this.loops);
    for (const redis of this.connections) redis.disconnect();
  }

  // --- reading ---------------------------------------------------------------

  private connection(): Redis {
    const redis = this.deps.connect();
    this.connections.push(redis);
    return redis;
  }

  private every(ms: number, task: () => Promise<unknown>): void {
    this.timers.push(
      setInterval(() => {
        if (!this.running) return;
        task().catch((err: unknown) =>
          this.deps.logger.warn({ err }, "telemetry background task failed"),
        );
      }, ms),
    );
  }

  private async readLoop(kind: StreamKind): Promise<void> {
    // XREADGROUP BLOCK holds its connection, so each stream reads on its own.
    const reader = new StreamGroup(this.connection(), this.groups[kind].opts);
    while (this.running) {
      try {
        if (this.failures[kind] > 0) await sleep(this.backoffMs(kind));
        const messages = await reader.readNew(
          this.deps.config.batchSize,
          BLOCK_MS,
        );
        if (messages.length > 0) await this.handle(kind, messages);
      } catch (err) {
        if (!this.running) break;
        this.failed(kind);
        this.deps.logger.warn({ err, stream: kind }, "telemetry read failed");
      }
    }
  }

  /** Processes one batch of a stream (also what tests and `reclaim` call). */
  async handle(kind: StreamKind, messages: StreamMessage[]): Promise<void> {
    try {
      switch (kind) {
        case "positions":
          await this.handlePositions(messages);
          break;
        case "status":
          await this.handleStatus(messages);
          break;
        case "alarms":
          await this.handleAlarms(messages);
          break;
        case "lbs":
          await this.handleLbs(messages);
          break;
      }
      this.failures[kind] = 0;
      this.retryAt[kind] = 0;
    } catch (err) {
      // Nothing unacknowledged is lost: it is reclaimed after reclaimIdleMs.
      this.failed(kind);
      this.deps.logger.warn(
        { err, stream: kind, count: messages.length },
        "telemetry batch failed; will be retried",
      );
    }
  }

  /** Backoff after the stream's consecutive failures: 1 s, 2 s, 4 s, … up to MAX_BACKOFF_MS. */
  private backoffMs(kind: StreamKind): number {
    return Math.min(1000 * 2 ** (this.failures[kind] - 1), MAX_BACKOFF_MS);
  }

  private failed(kind: StreamKind): void {
    this.failures[kind] += 1;
    this.retryAt[kind] = this.now().getTime() + this.backoffMs(kind);
  }

  /**
   * Retries messages stuck pending (failed batch, crashed replica) and
   * dead-letters those out of attempts. A stream whose batches keep failing
   * is skipped until its backoff has passed, so an outage doesn't burn
   * through delivery attempts; the other streams are reclaimed as usual.
   */
  async reclaim(): Promise<void> {
    for (const kind of Object.keys(this.groups) as StreamKind[]) {
      if (this.now().getTime() < this.retryAt[kind]) continue;
      const result = await this.groups[kind].reclaim(
        this.deps.config.reclaimIdleMs,
        this.deps.config.maxDeliveries,
      );
      if (result.deadLettered > 0) {
        this.stats.deadLettered += result.deadLettered;
        this.deps.logger.error(
          { stream: this.groups[kind].opts.stream, count: result.deadLettered },
          "telemetry messages dead-lettered after repeated failures",
        );
      }
      if (result.retry.length > 0) await this.handle(kind, result.retry);
    }
  }

  private async deadLetter(
    kind: StreamKind,
    message: StreamMessage,
    reason: string,
  ) {
    await this.groups[kind].deadLetter(message, reason);
    this.stats.deadLettered += 1;
    this.deps.logger.warn(
      { id: message.id, reason },
      "telemetry message dead-lettered",
    );
  }

  // --- positions ---------------------------------------------------------------

  private async handlePositions(messages: StreamMessage[]): Promise<void> {
    const { config } = this.deps;
    const now = this.now();
    const parsed: { message: StreamMessage; event: PositionEvent }[] = [];
    for (const message of messages) {
      const result = parseEvent(positionEventSchema, message.data);
      if (result.ok) parsed.push({ message, event: result.event });
      else await this.deadLetter("positions", message, result.reason);
    }
    const targets = await this.devices.resolve(parsed.map((p) => p.event.imei));

    const ack: string[] = [];
    const seen = new Map<string, Date>();
    const historical: FixInput[] = [];
    const byVehicle = new Map<string, FixInput[]>();
    for (const { message, event } of parsed) {
      const target = targets.get(event.imei);
      if (!target?.orgId) {
        this.stats.unknownDevice += 1;
        ack.push(message.id);
        continue;
      }
      const serverTime = new Date(event.serverTime);
      if (
        !seen.has(target.deviceId) ||
        seen.get(target.deviceId)! < serverTime
      ) {
        seen.set(target.deviceId, serverTime);
      }
      if (!target.vehicleId) {
        this.stats.notInstalled += 1;
        ack.push(message.id);
        continue;
      }
      const deviceTime = new Date(event.deviceTime);
      // The gateway already clamps a too-far-future deviceTime to its own
      // receive time before publishing, which makes this event's deviceTime
      // and serverTime nearly equal — so the skew check below can no longer
      // see it. Trust the gateway's own flag instead of re-deriving it.
      const gatewayClamped = event.deviceTimeClamped === true;
      const corrected =
        gatewayClamped ||
        deviceTime.getTime() - serverTime.getTime() >
          config.maxFutureSkewSeconds * 1000;
      const recordedAt = corrected ? serverTime : deviceTime;
      if (corrected) this.stats.clockCorrected += 1;
      // What the device actually reported, for the record: deviceTime itself
      // is already the gateway's correction once gatewayClamped is set.
      const reportedDeviceTime =
        gatewayClamped && event.reportedDeviceTime
          ? new Date(event.reportedDeviceTime)
          : deviceTime;
      if (
        now.getTime() - recordedAt.getTime() >
        config.maxPastAgeDays * 86_400_000
      ) {
        this.stats.tooOld += 1;
        ack.push(message.id);
        continue;
      }
      const fix: Fix = {
        lat: event.lat,
        lng: event.lng,
        recordedAt,
        satellites: event.satellites,
        gpsValid: event.gpsValid,
      };
      if (noiseReason(null, fix)) {
        this.stats.noise += 1;
        ack.push(message.id);
        continue;
      }
      const input: FixInput = {
        message,
        event,
        target,
        row: {
          organization_id: target.orgId,
          vehicle_id: target.vehicleId,
          device_id: target.deviceId,
          recorded_at: recordedAt,
          device_time: reportedDeviceTime,
          lat: event.lat,
          lng: event.lng,
          speed_kmph: event.speedKmph,
          heading: Math.round(event.heading),
          altitude_m: event.altitudeM ?? null,
          satellites: event.satellites,
          gps_valid: event.gpsValid,
          ignition: event.ignition ?? null,
          battery_voltage: event.batteryVoltage ?? null,
          gsm_signal:
            event.gsmSignal == null ? null : Math.round(event.gsmSignal),
          is_historical: event.isHistorical,
          time_corrected: corrected,
          source: "GPS",
          accuracy_m: null,
        },
      };
      if (event.isHistorical) {
        historical.push(input);
      } else {
        const list = byVehicle.get(target.vehicleId) ?? [];
        list.push(input);
        byVehicle.set(target.vehicleId, list);
      }
    }

    // Live state first (per vehicle, in order, under its lock), then one
    // batched insert, then the acknowledgement: a crash anywhere in between
    // only causes a redelivery, which every step ignores.
    const toStore: FixInput[] = [...historical];
    const events: RealtimeEvent[] = [];
    const failedVehicles = new Set<string>();
    const observed: VehicleFixes[] = [];
    await mapLimit(
      [...byVehicle],
      VEHICLE_CONCURRENCY,
      async ([vehicleId, fixes]) => {
        fixes.sort(
          (a, b) => a.row.recorded_at.getTime() - b.row.recorded_at.getTime(),
        );
        try {
          const outcome = await this.applyVehicle(fixes, now);
          const kept = fixes.filter((f) => !outcome.rejected.has(f));
          toStore.push(...kept);
          events.push(...outcome.events);
          const target = fixes[0].target;
          observed.push({
            orgId: target.orgId!,
            vehicleId,
            siteId: target.siteId,
            tripId: outcome.trip?.id ?? null,
            routeId: outcome.trip?.route_id ?? null,
            fixes: kept.map((f) => ({
              recordedAt: f.row.recorded_at,
              lat: f.row.lat,
              lng: f.row.lng,
              speedKmph: f.row.speed_kmph,
            })),
          });
        } catch (err) {
          failedVehicles.add(vehicleId);
          toStore.push(...fixes);
          this.deps.logger.warn(
            { err, vehicleId },
            "live update failed; will be retried",
          );
        }
      },
    );

    await this.deps.repo.insertPositions(toStore.map((f) => f.row));
    this.stats.stored += toStore.length;
    await this.deps.repo.touchSeen(seen);
    // Alerts before the acknowledgement: a failure here retries the batch.
    if (observed.length > 0) await this.deps.observer.onFixes(observed);
    for (const fixes of byVehicle.values()) {
      for (const f of fixes) {
        if (!failedVehicles.has(f.row.vehicle_id)) ack.push(f.message.id);
      }
    }
    for (const f of historical) ack.push(f.message.id);
    await this.groups.positions.ack(ack);
    await this.publish(events);
    if (failedVehicles.size > 0)
      throw new Error("live update failed for some vehicles");
  }

  /** One vehicle's live fixes of a batch, in time order, in one locked transaction. */
  private async applyVehicle(
    fixes: FixInput[],
    now: Date,
  ): Promise<VehicleOutcome> {
    const { config } = this.deps;
    const target = fixes[0].target;
    const orgId = target.orgId!;
    const vehicleId = target.vehicleId!;
    const rejected = new Set<FixInput>();

    return this.deps.repo.transaction(async (repo, trx) => {
      const { live, trip } = await repo.lockAndReadVehicle(orgId, vehicleId);
      const lastGpsAt = live?.gps_recorded_at ?? null;
      let previous: Fix | null =
        live && live.location_source === "GPS"
          ? {
              lat: live.lat,
              lng: live.lng,
              recordedAt: live.recorded_at,
              satellites: live.satellites,
              gpsValid: true,
            }
          : null;
      const distance = new Map<string, number>();
      const stops: TrackedStop[] = trip ? trip.stops.map(toTracked) : [];
      const changedStops = new Set<TrackedStop>();
      let accepted: FixInput | null = null;

      for (const input of fixes) {
        const at = input.row.recorded_at;
        if (lastGpsAt && at <= lastGpsAt) {
          this.stats.stale += 1;
          continue;
        }
        if (accepted && at <= accepted.row.recorded_at) continue;
        const fix: Fix = {
          lat: input.row.lat,
          lng: input.row.lng,
          recordedAt: at,
          satellites: input.row.satellites,
          gpsValid: input.row.gps_valid,
        };
        if (noiseReason(previous, fix)) {
          this.stats.noise += 1;
          rejected.add(input);
          continue;
        }
        if (previous) {
          const day = localDate(at, target.timezone);
          const meters = haversineMeters(
            previous.lat,
            previous.lng,
            fix.lat,
            fix.lng,
          );
          distance.set(day, (distance.get(day) ?? 0) + meters);
        }
        if (trip && (!trip.started_at || at >= trip.started_at)) {
          for (const stop of applyFix(stops, {
            lat: fix.lat,
            lng: fix.lng,
            speedKmph: input.row.speed_kmph ?? 0,
            at,
          })) {
            changedStops.add(stop);
          }
        }
        previous = fix;
        accepted = input;
      }
      const tripRef = trip ? { id: trip.id, route_id: trip.route_id } : null;
      if (!accepted) return { rejected, events: [], trip: tripRef };

      const row = accepted.row;
      const state = classifyMovement(row.speed_kmph, row.ignition);
      const next: LiveStatusRow = {
        vehicle_id: vehicleId,
        organization_id: orgId,
        device_id: target.deviceId,
        lat: row.lat,
        lng: row.lng,
        speed_kmph: row.speed_kmph,
        heading: row.heading,
        satellites: row.satellites,
        ignition: row.ignition,
        movement_state: state,
        location_source: "GPS",
        accuracy_m: null,
        recorded_at: row.recorded_at,
        gps_recorded_at: row.recorded_at,
        trip_id: trip?.id ?? null,
        route_id: trip?.route_id ?? null,
      };
      const written = await repo.writeLive(next, distance, { kind: "GPS" });
      if (!written) return { rejected, events: [], trip: tripRef };
      if (trip && changedStops.size > 0) {
        await repo.updateStopEvents(
          orgId,
          [...changedStops].map(fromTracked(trip)),
        );
        // Same transaction as trip_stop_events: a rollback emits nothing,
        // and a replayed fix is stale by then, so nothing is emitted twice.
        for (const event of stopEvents(orgId, vehicleId, trip, changedStops)) {
          await this.deps.events.publish(trx, event);
        }
      }
      this.stats.liveUpdates += 1;

      // Backlog the worker is catching up on is the latest known position,
      // but not news: it isn't pushed (and never stamped OFFLINE).
      const fresh =
        now.getTime() - row.recorded_at.getTime() <=
        config.liveMaxAgeSeconds * 1000;
      if (!fresh) return { rejected, events: [], trip: tripRef };
      const stateChanged =
        live?.movement_state !== state || live?.trip_id !== (trip?.id ?? null);
      const events: RealtimeEvent[] = [];
      if (stateChanged || (await this.claimPublishSlot(vehicleId))) {
        events.push(
          this.event(target, trip, "vehicle.position", {
            vehicleId,
            siteId: target.siteId,
            position: {
              lat: row.lat,
              lng: row.lng,
              speedKmph: row.speed_kmph,
              heading: row.heading,
              recordedAt: row.recorded_at.toISOString(),
              source: "GPS",
              accuracyM: null,
            },
            movementState: state,
            ignition: row.ignition,
            online: true,
            tripId: trip?.id ?? null,
            routeId: trip?.route_id ?? null,
            routeCode: trip?.route_code ?? null,
            routeName: trip?.route_name ?? null,
          }),
        );
      }
      if (trip && changedStops.size > 0) {
        const progress = progressOf(
          stops.map((s) => ({
            status: s.status,
            sequence: s.sequence,
            name: trip.stops.find((t) => t.id === s.id)?.name ?? "",
          })),
        );
        events.push(
          this.event(target, trip, "trip.progress", {
            tripId: trip.id,
            routeId: trip.route_id,
            vehicleId,
            ...progress,
          }),
        );
      }
      return { rejected, events, trip: tripRef };
    });
  }

  /** At most one non-state-change position push per vehicle per throttle window, across replicas. */
  private async claimPublishSlot(vehicleId: string): Promise<boolean> {
    const ms = this.deps.config.publishThrottleMs;
    if (ms === 0) return true;
    try {
      const ok = await this.connections[0].set(
        this.deps.keys.publishThrottle(vehicleId),
        "1",
        "PX",
        ms,
        "NX",
      );
      return ok === "OK";
    } catch {
      return true;
    }
  }

  private event(
    target: DeviceTarget,
    trip: { route_id: string } | null,
    type: string,
    data: unknown,
  ): RealtimeEvent {
    const rooms = [`org:${target.orgId}`, `vehicle:${target.vehicleId}`];
    if (target.siteId) rooms.push(`site:${target.siteId}`);
    if (trip) rooms.push(`route:${trip.route_id}`);
    return { type, orgId: target.orgId!, rooms, data };
  }

  /** Realtime is best effort: a failed publish never fails the batch (clients also poll). */
  private async publish(events: RealtimeEvent[]): Promise<void> {
    for (const event of events) {
      try {
        await this.deps.publisher.publish(event);
      } catch (err) {
        this.deps.logger.warn(
          { err, type: event.type },
          "realtime publish failed",
        );
      }
    }
  }

  // --- status ------------------------------------------------------------------

  private async handleStatus(messages: StreamMessage[]): Promise<void> {
    const parsed = [];
    for (const message of messages) {
      const result = parseEvent(statusEventSchema, message.data);
      if (result.ok) parsed.push({ message, event: result.event });
      else await this.deadLetter("status", message, result.reason);
    }
    const targets = await this.devices.resolve(parsed.map((p) => p.event.imei));
    const events: RealtimeEvent[] = [];
    const observed: ObservedStatus[] = [];
    // In stream order: status events are rare, and the SQL guard ignores older ones anyway.
    for (const { event } of parsed) {
      const target = targets.get(event.imei);
      if (!target?.orgId || event.unknown) {
        this.stats.unknownDevice += 1;
        continue;
      }
      const row = await this.deps.repo.applyStatus(target.deviceId, {
        online: event.online,
        statusAt: new Date(event.serverTime),
        reason: event.reason,
        ignition: event.ignition,
        batteryVoltage: event.batteryVoltage,
        batteryPercent: event.batteryPercent,
        externalVoltage: event.externalVoltage,
        externalPower: event.externalPower,
        gsmSignal: event.gsmSignal,
        fuelCut: event.fuelCut,
        armed: event.armed,
        iccid: event.iccid,
        imsi: event.imsi,
      });
      this.stats.statuses += 1;
      if (row && target.vehicleId) {
        observed.push({
          orgId: target.orgId,
          vehicleId: target.vehicleId,
          siteId: target.siteId,
          deviceId: target.deviceId,
          statusAt: new Date(event.serverTime),
          online: row.online,
          batteryPercent: row.battery_percent,
          externalPower: row.external_power,
        });
        events.push(
          this.event(target, null, "vehicle.status", {
            vehicleId: target.vehicleId,
            online: row.online,
            lastSeenAt: row.last_seen_at?.toISOString() ?? null,
            ...(row.online ? {} : { movementState: "OFFLINE" }),
            batteryPercent: row.battery_percent,
            batteryVoltage: row.battery_voltage,
            externalPower: row.external_power,
            gsmSignal: row.gsm_signal,
            ignition: row.ignition,
          }),
        );
      }
    }
    if (observed.length > 0) await this.deps.observer.onStatus(observed);
    await this.groups.status.ack(parsed.map((p) => p.message.id));
    await this.publish(events);
  }

  /** Devices online but silent for liveOfflineSeconds go OFFLINE (one replica at a time). */
  async sweepOffline(): Promise<number> {
    const cutoff = new Date(
      this.now().getTime() - this.deps.config.liveOfflineSeconds * 1000,
    );
    let swept: Awaited<ReturnType<TelemetryRepository["sweepOffline"]>> = [];
    await this.deps.repo.exclusively(
      "telemetry_offline_sweep",
      async (repo) => {
        swept = await repo.sweepOffline(cutoff);
      },
    );
    await this.publish(
      swept
        .filter((row) => row.vehicle_id && row.organization_id)
        .map((row) => ({
          type: "vehicle.status",
          orgId: row.organization_id!,
          rooms: [
            `org:${row.organization_id}`,
            `vehicle:${row.vehicle_id}`,
            ...(row.site_id ? [`site:${row.site_id}`] : []),
          ],
          data: {
            vehicleId: row.vehicle_id,
            online: false,
            lastSeenAt: new Date(row.last_seen_at).toISOString(),
            movementState: "OFFLINE",
          },
        })),
    );
    return swept.length;
  }

  // --- alarms ------------------------------------------------------------------

  private async handleAlarms(messages: StreamMessage[]): Promise<void> {
    const parsed = [];
    for (const message of messages) {
      const result = parseEvent(alarmEventSchema, message.data);
      if (result.ok) parsed.push({ message, event: result.event });
      else await this.deadLetter("alarms", message, result.reason);
    }
    const targets = await this.devices.resolve(parsed.map((p) => p.event.imei));
    const seen = new Map<string, Date>();
    for (const { message, event } of parsed) {
      const target = targets.get(event.imei);
      if (!target?.orgId) {
        this.stats.unknownDevice += 1;
        await this.groups.alarms.ack([message.id]);
        continue;
      }
      seen.set(target.deviceId, new Date(event.serverTime));
      const stored = await this.deps.repo.insertAlarm({
        organization_id: target.orgId,
        device_id: target.deviceId,
        vehicle_id: target.vehicleId,
        protocol: event.protocol,
        alarm_code: event.alarmCode,
        alarm_name: event.alarmName ?? null,
        device_time: new Date(event.deviceTime),
        server_time: new Date(event.serverTime),
        lat: event.lat,
        lng: event.lat === null ? null : event.lng,
      });
      if (stored) {
        this.stats.alarms += 1;
        await this.deps.alarmSink.onAlarm(stored);
      }
      await this.groups.alarms.ack([message.id]);
    }
    await this.deps.repo.touchSeen(seen);
  }

  // --- LBS ---------------------------------------------------------------------

  private async handleLbs(messages: StreamMessage[]): Promise<void> {
    const parsed = [];
    for (const message of messages) {
      const result = parseEvent(lbsEventSchema, message.data);
      if (result.ok) parsed.push({ message, event: result.event });
      else await this.deadLetter("lbs", message, result.reason);
    }
    const targets = await this.devices.resolve(parsed.map((p) => p.event.imei));
    const seen = new Map<string, Date>();
    const events: RealtimeEvent[] = [];
    for (const { message, event } of parsed) {
      const target = targets.get(event.imei);
      if (target?.orgId) seen.set(target.deviceId, new Date(event.serverTime));
      // Old scans would only fill in history at a geolocation cost.
      if (!target?.orgId || !target.vehicleId || event.isHistorical) {
        this.stats.lbsSkipped += 1;
        await this.groups.lbs.ack([message.id]);
        continue;
      }
      const located = await this.deps.lbsLocator.locate(event);
      if (!located) {
        this.stats.lbsSkipped += 1;
        await this.groups.lbs.ack([message.id]);
        continue;
      }
      const recordedAt = new Date(event.deviceTime);
      const event_ = await this.applyLbs(target, recordedAt, located);
      if (event_) events.push(event_);
      await this.groups.lbs.ack([message.id]);
    }
    await this.deps.repo.touchSeen(seen);
    await this.publish(events);
  }

  private async applyLbs(
    target: DeviceTarget,
    recordedAt: Date,
    located: { lat: number; lng: number; accuracyM: number },
  ): Promise<RealtimeEvent | null> {
    const { config } = this.deps;
    const orgId = target.orgId!;
    const vehicleId = target.vehicleId!;
    return this.deps.repo.transaction(async (repo) => {
      await repo.insertPositions([
        {
          organization_id: orgId,
          vehicle_id: vehicleId,
          device_id: target.deviceId,
          recorded_at: recordedAt,
          device_time: recordedAt,
          lat: located.lat,
          lng: located.lng,
          speed_kmph: null,
          heading: null,
          altitude_m: null,
          satellites: null,
          gps_valid: false,
          ignition: null,
          battery_voltage: null,
          gsm_signal: null,
          is_historical: false,
          time_corrected: false,
          source: "LBS",
          accuracy_m: located.accuracyM,
        },
      ]);
      const { live, trip } = await repo.lockAndReadVehicle(orgId, vehicleId);
      const freshMs = config.lbsGpsFreshSeconds * 1000;
      if (live && live.recorded_at >= recordedAt) return null;
      if (
        live?.gps_recorded_at &&
        recordedAt.getTime() - live.gps_recorded_at.getTime() < freshMs
      ) {
        return null; // a recent GPS fix beats a cell-tower estimate
      }
      const state: MovementState = live?.movement_state ?? "STOPPED";
      const written = await repo.writeLive(
        {
          vehicle_id: vehicleId,
          organization_id: orgId,
          device_id: target.deviceId,
          lat: located.lat,
          lng: located.lng,
          speed_kmph: null,
          heading: null,
          satellites: null,
          ignition: live?.ignition ?? null,
          movement_state: state,
          location_source: "LBS",
          accuracy_m: located.accuracyM,
          recorded_at: recordedAt,
          gps_recorded_at: null,
          trip_id: trip?.id ?? null,
          route_id: trip?.route_id ?? null,
        },
        new Map(),
        { kind: "LBS", lbsFreshSeconds: config.lbsGpsFreshSeconds },
      );
      if (!written) return null;
      this.stats.lbsLocated += 1;
      // Not fed to stops or distance: an estimate this coarse would mislead them.
      return this.event(target, trip, "vehicle.position", {
        vehicleId,
        siteId: target.siteId,
        position: {
          lat: located.lat,
          lng: located.lng,
          speedKmph: null,
          heading: null,
          recordedAt: recordedAt.toISOString(),
          source: "LBS",
          accuracyM: located.accuracyM,
        },
        movementState: state,
        ignition: live?.ignition ?? null,
        online: true,
        tripId: trip?.id ?? null,
        routeId: trip?.route_id ?? null,
        routeCode: trip?.route_code ?? null,
        routeName: trip?.route_name ?? null,
      });
    });
  }

  /** Per stream: consumer-group pending and lag, and dead-letter length (metrics). */
  async streamStats(): Promise<
    {
      stream: string;
      group: string;
      pending: number;
      lag: number | null;
      deadLetters: number;
    }[]
  > {
    return Promise.all(
      Object.values(this.groups).map(async (g) => ({
        stream: g.opts.stream,
        group: g.opts.group,
        ...(await g.stats()),
      })),
    );
  }

  // --- maintenance -------------------------------------------------------------

  async ensurePartitions(): Promise<void> {
    try {
      await this.deps.repo.ensurePartitions(PARTITION_MONTHS_AHEAD);
    } catch (err) {
      // A month whose rows already sit in positions_default can't get its own
      // partition; history still works (DEFAULT), see the README to repair.
      this.deps.logger.error({ err }, "creating positions partitions failed");
    }
  }
}

/** Arrivals and departures among the stops this batch changed (skips emit nothing). */
function stopEvents(
  orgId: string,
  vehicleId: string,
  trip: RunningTrip,
  changed: Set<TrackedStop>,
): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (const stop of [...changed].sort((a, b) => a.sequence - b.sequence)) {
    const before = trip.stops.find((s) => s.id === stop.id)!;
    const payload = {
      tripId: trip.id,
      routeId: trip.route_id,
      siteId: trip.site_id,
      vehicleId,
      tripDate: trip.trip_date,
      tripStopId: stop.id,
      stopId: before.stop_id,
      sequence: stop.sequence,
      scheduledAt: stop.scheduledAt.toISOString(),
      delaySeconds: stop.delaySeconds,
    };
    if (!before.arrived_at && stop.arrivedAt) {
      events.push(
        domainEvent("trip.stop.arrived", {
          orgId,
          aggregateId: trip.id,
          occurredAt: stop.arrivedAt,
          payload: { ...payload, arrivedAt: stop.arrivedAt.toISOString() },
        }),
      );
    }
    if (!before.departed_at && stop.departedAt) {
      events.push(
        domainEvent("trip.stop.departed", {
          orgId,
          aggregateId: trip.id,
          occurredAt: stop.departedAt,
          payload: { ...payload, departedAt: stop.departedAt.toISOString() },
        }),
      );
    }
  }
  return events;
}

function toTracked(stop: RunningTripStop): TrackedStop {
  return {
    id: stop.id,
    sequence: stop.sequence,
    latitude: stop.latitude,
    longitude: stop.longitude,
    radiusMeters: stop.radius_meters,
    scheduledAt: stop.scheduled_at,
    status: stop.status,
    dwellStartedAt: stop.dwell_started_at,
    arrivedAt: stop.arrived_at,
    departedAt: stop.departed_at,
    delaySeconds: stop.delay_seconds,
  };
}

function fromTracked(trip: RunningTrip) {
  return (stop: TrackedStop): RunningTripStop => {
    const original = trip.stops.find((s) => s.id === stop.id)!;
    return {
      ...original,
      status: stop.status,
      dwell_started_at: stop.dwellStartedAt,
      arrived_at: stop.arrivedAt,
      departed_at: stop.departedAt,
      delay_seconds: stop.delaySeconds,
    };
  };
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
) {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const item = items[next];
        next += 1;
        await work(item);
      }
    },
  );
  await Promise.all(runners);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
