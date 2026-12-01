// Public API of the tracking module: other modules and the entry points import only from here.
import type { Knex } from "knex";
import type { Logger } from "pino";
import type { TelemetryConfig } from "../../config.js";
import type {
  RealtimePublisher,
  RoomAuthorizer,
} from "../../core/realtime/index.js";
import type { Redis, RedisKeys } from "../../core/redis/index.js";
import {
  outboxEventPublisher,
  type EventPublisher,
} from "../../core/events/index.js";
import { TelemetryRepository } from "./repository/telemetry.repository.js";
import { TrackingRepository } from "./repository/tracking.repository.js";
import {
  NO_LBS_LOCATOR,
  NO_TELEMETRY_OBSERVER,
  type DeviceAlarmSink,
  type LbsLocator,
  type TelemetryObserver,
} from "./telemetry/ports.js";
import { TelemetryWorker } from "./telemetry/telemetry-worker.js";
import { TrackingAccess } from "./tracking-access.js";
import { toLiveVehicle } from "./tracking.service.js";
import type { LiveVehicle } from "./tracking.model.js";

export { createTrackingRouter } from "./route/index.js";
export { liveState, liveStateSql } from "./lib/movement.js";
export type { LiveState } from "./lib/movement.js";
export { TelemetryWorker } from "./telemetry/telemetry-worker.js";
export {
  createTripRealtimeSubscriber,
  TRIP_REALTIME_MAX_AGE_SECONDS,
} from "./trip-realtime.subscriber.js";
export type { TelemetryStats } from "./telemetry/telemetry-worker.js";
export { NO_LBS_LOCATOR, NO_TELEMETRY_OBSERVER } from "./telemetry/ports.js";
export type {
  ApproximateLocation,
  DeviceAlarmSink,
  LbsLocator,
  ObservedFix,
  ObservedStatus,
  TelemetryObserver,
  VehicleFixes,
} from "./telemetry/ports.js";
export type { DeviceAlarm, LiveVehicle } from "./tracking.model.js";

/**
 * One vehicle's live state with no access check, for modules that decide
 * access themselves (the parent portal: only while the child's trip runs).
 */
export interface LiveVehicleReader {
  vehicle(orgId: string, vehicleId: string): Promise<LiveVehicle | undefined>;
}

export function createLiveVehicleReader(
  db: Knex,
  offlineSeconds: number,
  now: () => Date = () => new Date(),
): LiveVehicleReader {
  const repo = new TrackingRepository(db);
  return {
    async vehicle(orgId, vehicleId) {
      const [row] = await repo.liveRows(orgId, { siteIds: null, vehicleId });
      return row ? toLiveVehicle(row, now(), offlineSeconds) : undefined;
    },
  };
}

/** Realtime room checks (org/site/vehicle/route) for core/realtime. */
export function createTrackingRoomAuthorizer(db: Knex): RoomAuthorizer {
  const access = new TrackingAccess(new TrackingRepository(db));
  return { canJoin: (actor, room) => access.canJoin(actor, room) };
}

/**
 * Maintenance job (E0.6): drops monthly `positions` partitions older than
 * `months` (current UTC month excluded from the count; never the current or
 * future months, never DEFAULT). 0 disables it.
 */
export function positionsRetentionJob(months: number) {
  return {
    name: "positions-partitions",
    async run(trx: Knex): Promise<number> {
      if (months <= 0) return 0;
      const dropped = await new TelemetryRepository(
        trx,
      ).dropPartitionsOlderThan(months);
      return dropped.length;
    },
  };
}

/** Logs stored alarms (scripts, tests); worker.ts wires the alert module's sink. */
export function logAlarmSink(logger: Logger): DeviceAlarmSink {
  return {
    async onAlarm(alarm) {
      logger.info(
        {
          alarmId: alarm.id,
          code: alarm.alarm_code,
          name: alarm.alarm_name,
          vehicleId: alarm.vehicle_id,
        },
        "device alarm stored",
      );
    },
  };
}

export function createTelemetryWorker(deps: {
  db: Knex;
  connect: () => Redis;
  keys: RedisKeys;
  publisher: RealtimePublisher;
  config: TelemetryConfig;
  logger: Logger;
  alarmSink?: DeviceAlarmSink;
  lbsLocator?: LbsLocator;
  observer?: TelemetryObserver;
  events?: EventPublisher;
  now?: () => Date;
}): TelemetryWorker {
  return new TelemetryWorker({
    repo: new TelemetryRepository(deps.db),
    connect: deps.connect,
    keys: deps.keys,
    publisher: deps.publisher,
    config: deps.config,
    logger: deps.logger,
    alarmSink: deps.alarmSink ?? logAlarmSink(deps.logger),
    lbsLocator: deps.lbsLocator ?? NO_LBS_LOCATOR,
    observer: deps.observer ?? NO_TELEMETRY_OBSERVER,
    events: deps.events ?? outboxEventPublisher,
    now: deps.now,
  });
}
