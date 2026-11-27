import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Redis } from 'ioredis';
import { RedisService } from '../../common/redis/redis.service.js';
import { haversineDistanceMeters } from '../../modules/transport/utils/geo.util.js';
import {
  Deduper,
  checkNoise,
  classifyMovementState,
  isOutOfOrder,
  parseGpsPosition,
} from './pipeline/index.js';
import { TripHandoffService } from './services/trip-handoff.service.js';
import { AlertEngineService } from './pipeline/alert-engine.service.js';
import {
  TELEMETRY_STORE,
  type TelemetryPositionInsert,
  type TelemetryStore,
  type TelemetryVehicle,
} from './persistence/telemetry.store.js';
import { StreamGroup, type StreamMessage } from './stream/stream-group.js';
import { LbsLocator } from './lbs/lbs-locator.js';
import { TransientLocateError, UnwiredLabsClient, type LbsScanInput } from './lbs/unwired-labs.client.js';

const STREAM = process.env.GPS_POSITION_STREAM ?? 'gps.position.v1';
const ALARM_STREAM = process.env.GPS_ALARM_STREAM ?? 'gps.alarm.v1';
const GROUP = process.env.TELEMETRY_GROUP ?? 'telemetry';
const ALARM_GROUP = process.env.ALERTS_GROUP ?? 'alerts';
const LBS_STREAM = process.env.GPS_LBS_STREAM ?? 'gps.lbs.v1';
const LBS_GROUP = process.env.LBS_GROUP ?? 'lbs';
const LIVE_THROTTLE_MS = 3_000;
const BATCH_MAX = 500;
const BATCH_FLUSH_MS = 1_000;
const OFFLINE_MS = 5 * 60_000;
/** A message pending this long (crash, failed handling, failed insert) is redelivered. */
const RECLAIM_IDLE_MS = Number(process.env.TELEMETRY_RECLAIM_IDLE_MS ?? 60_000);
/** After this many deliveries a message goes to the `<stream>.dead` dead-letter stream. */
const MAX_DELIVERIES = Number(process.env.TELEMETRY_MAX_DELIVERIES ?? 10);
const RECLAIM_EVERY_MS = 30_000;
const DEAD_LETTER_MAXLEN = 100_000;
/** Read backoff while failures repeat (e.g. Postgres down): 1 s, 2 s, 4 s … capped. */
const MAX_BACKOFF_MS = 30_000;

/** A position waiting to be inserted, with the stream message to acknowledge once it is. */
interface PendingInsert {
  row: TelemetryPositionInsert;
  messageId: string;
}

/**
 * TEL-01..07 — consume gps.position.v1, enrich, filter, persist, live-status,
 * trip-tracker, alert hand-off, publish live:{orgId}.
 *
 * Delivery is at-least-once, so no position is lost to a crash or a DB error:
 * - a position's stream message is acknowledged only after its batch insert
 *   succeeds (messages dropped on purpose — unknown IMEI, noise, duplicate —
 *   are acknowledged at once);
 * - a message whose handling or insert fails stays pending and is redelivered
 *   after RECLAIM_IDLE_MS, also when this process crashed holding it;
 * - after MAX_DELIVERIES it is moved to `<stream>.dead` so it can't block the rest;
 * - while failures repeat, reading backs off and redelivery pauses, so an
 *   outage doesn't burn through delivery attempts.
 * Redelivery is safe: the insert ignores (device_id, recorded_at) conflicts.
 */
@Injectable()
export class TelemetryConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelemetryConsumerService.name);
  private streams: Redis | null = null;
  private alarms: Redis | null = null;
  private positionGroup: StreamGroup | null = null;
  private alarmGroup: StreamGroup | null = null;
  private lbsGroup: StreamGroup | null = null;
  private lbsRedis: Redis | null = null;
  /** Null when no UNWIRED_LABS_TOKEN is configured: scans are then acknowledged without lookup. */
  private lbsLocator: LbsLocator | null = null;
  private reclaimTimer: NodeJS.Timeout | null = null;
  /** Consecutive failed handlings/inserts; > 0 means back off and pause redelivery. */
  private consecutiveFailures = 0;
  private flushing: Promise<void> | null = null;
  private publisher: Redis | null = null;
  private running = false;
  private readonly deduper = new Deduper();
  private readonly lastEmitAt = new Map<string, number>();
  private pending: PendingInsert[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private loop: Promise<void> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    @Inject(TELEMETRY_STORE) private readonly store: TelemetryStore,
    private readonly tripHandoff: TripHandoffService,
    private readonly engine: AlertEngineService,
  ) {}

  async onModuleInit() {
    const opts = {
      host: this.config.get<string>('redis.host') ?? 'localhost',
      port: this.config.get<number>('redis.port') ?? 6379,
      password: this.config.get<string>('redis.password') || undefined,
      maxRetriesPerRequest: 1,
    };
    this.streams = new Redis(opts);
    this.alarms = new Redis(opts);
    this.publisher = new Redis(opts);
    const host = hostname();
    this.positionGroup = new StreamGroup(this.streams, {
      stream: STREAM,
      group: GROUP,
      consumer: `tel-${host}-${process.pid}`,
      deadLetterStream: `${STREAM}.dead`,
      deadLetterMaxLen: DEAD_LETTER_MAXLEN,
    });
    this.alarmGroup = new StreamGroup(this.alarms, {
      stream: ALARM_STREAM,
      group: ALARM_GROUP,
      consumer: `alr-${host}-${process.pid}`,
      deadLetterStream: `${ALARM_STREAM}.dead`,
      deadLetterMaxLen: DEAD_LETTER_MAXLEN,
    });
    this.lbsRedis = new Redis(opts);
    this.lbsGroup = new StreamGroup(this.lbsRedis, {
      stream: LBS_STREAM,
      group: LBS_GROUP,
      consumer: `lbs-${host}-${process.pid}`,
      deadLetterStream: `${LBS_STREAM}.dead`,
      deadLetterMaxLen: DEAD_LETTER_MAXLEN,
    });
    const token = this.config.get<string>('lbs.unwiredLabsToken');
    if (token) {
      const client = new UnwiredLabsClient({ token, region: this.config.get<string>('lbs.unwiredLabsRegion') ?? 'eu1' });
      this.lbsLocator = new LbsLocator(client, this.redis.client, this.logger);
    } else {
      this.logger.warn('UNWIRED_LABS_TOKEN not set: cell-tower / Wi-Fi scans will not be geolocated');
    }
    for (const group of [this.positionGroup, this.alarmGroup, this.lbsGroup]) {
      await group.ensureGroup().catch((err: Error) => this.logger.warn(`stream group ${group.opts.stream}: ${err.message}`));
    }
    this.running = true;
    this.flushTimer = setInterval(() => {
      void this.flush().catch((err) => this.logger.warn(err.message));
    }, BATCH_FLUSH_MS);
    this.sweepTimer = setInterval(() => {
      void this.markOffline().catch((err) => this.logger.warn(err.message));
    }, 30_000);
    this.reclaimTimer = setInterval(() => {
      void this.reclaim().catch((err) => this.logger.warn(`reclaim: ${(err as Error).message}`));
    }, RECLAIM_EVERY_MS);
    this.loop = this.readLoop();
    void this.readAlarmLoop();
    void this.readLbsLoop();
    this.logger.log(`Telemetry consumer on ${STREAM} group=${GROUP}; alarms ${ALARM_STREAM}`);
  }

  async onModuleDestroy() {
    this.running = false;
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    if (this.reclaimTimer) clearInterval(this.reclaimTimer);
    // Best effort: anything not inserted here stays unacknowledged and is redelivered after restart.
    await this.flush();
    this.streams?.disconnect();
    this.alarms?.disconnect();
    this.lbsRedis?.disconnect();
    this.publisher?.disconnect();
  }

  private async readLoop() {
    while (this.running && this.positionGroup) {
      try {
        await this.backoffIfFailing();
        const messages = await this.positionGroup.readNew(100, 1000);
        for (const message of messages) await this.processPosition(message);
      } catch (error) {
        if (!this.running) break;
        this.logger.warn(`xreadgroup: ${(error as Error).message}`);
        await sleep(1000);
      }
    }
  }

  /**
   * Handles one position message. Dropped-on-purpose messages are acknowledged
   * now; kept ones are acknowledged by `flush()` after the insert. A message
   * whose handling throws is left pending for redelivery.
   */
  private async processPosition(message: StreamMessage) {
    const group = this.positionGroup!;
    let raw: unknown;
    try {
      raw = JSON.parse(message.data ?? '');
    } catch {
      await group.deadLetter(message, 'unparseable JSON');
      return;
    }
    try {
      const row = await this.handle(raw);
      this.recordSuccess();
      if (!row) {
        await group.ack([message.id]);
        return;
      }
      this.pending.push({ row, messageId: message.id });
      if (this.pending.length >= BATCH_MAX) await this.flush();
    } catch (error) {
      this.recordFailure();
      this.logger.warn(`position ${message.id} will be retried: ${(error as Error).message}`);
    }
  }

  /**
   * Returns the row to insert, or null when the position is dropped on purpose.
   * Live side effects (live status, trip, alerts, publish) run before it
   * returns, so if any of them throws, the message is retried as a whole.
   */
  private async handle(raw: unknown): Promise<TelemetryPositionInsert | null> {
    const event = parseGpsPosition(raw);
    if (!event) return null;

    const enriched = await this.enrich(event.imei);
    if (!enriched) {
      this.logger.warn(`Unknown/unallocated IMEI ${event.imei}, dropping`);
      return null;
    }

    const recordedAt = new Date(event.deviceTime);
    if (Number.isNaN(recordedAt.getTime())) return null;

    const dedupeKey = recordedAt.toISOString();
    if (!this.deduper.admit(enriched.device.id, dedupeKey)) return null;
    try {
      return await this.handleAdmitted(event, enriched, recordedAt);
    } catch (error) {
      // Let the retry through the deduper.
      this.deduper.forget(enriched.device.id, dedupeKey);
      throw error;
    }
  }

  private async handleAdmitted(
    event: NonNullable<ReturnType<typeof parseGpsPosition>>,
    enriched: { vehicle: TelemetryVehicle; device: { id: string } },
    recordedAt: Date,
  ): Promise<TelemetryPositionInsert | null> {

    const live = await this.store.findLiveStatus(enriched.vehicle.id);
    // An LBS estimate can be ~1 km off: don't judge a GPS fix against it.
    const prev = live?.lat != null && live.lng != null && live.recordedAt && live.locationSource !== 'LBS'
      ? {
          lat: live.lat,
          lng: live.lng,
          recordedAt: live.recordedAt,
          satellites: live.satellites ?? 0,
          gpsValid: live.gpsValid ?? true,
        }
      : null;

    const noise = checkNoise(prev, {
      lat: event.lat,
      lng: event.lng,
      recordedAt,
      satellites: event.satellites ?? 0,
      gpsValid: event.gpsValid !== false,
    });
    if (noise.isNoise) {
      this.logger.debug(`noise ${event.imei} ${noise.reason}`);
      return null;
    }

    const movementState = classifyMovementState({
      // null/absent = device does not report ignition; classifyMovementState then uses speed.
      ignition: typeof event.ignition === 'boolean' ? event.ignition : null,
      speedKmph: event.speedKmph ?? 0,
      secondsSinceLastPacket: Math.max(0, (Date.now() - recordedAt.getTime()) / 1000),
    });

    const historical = event.isHistorical === true;
    const row: TelemetryPositionInsert = {
      id: randomUUID(),
      organizationId: enriched.vehicle.organizationId,
      vehicleId: enriched.vehicle.id,
      deviceId: enriched.device.id,
      recordedAt,
      lat: event.lat,
      lng: event.lng,
      speedKmph: event.speedKmph ?? null,
      heading: event.heading ?? null,
      satellites: event.satellites ?? null,
      gpsValid: event.gpsValid !== false,
      ignition: event.ignition ?? null,
      batteryVoltage: event.batteryVoltage ?? null,
      gsmSignal: event.gsmSignal ?? null,
      isHistorical: historical,
      movementState,
    };

    if (historical) return row;
    if (isOutOfOrder(live?.recordedAt ?? null, recordedAt)) return row;

    if (live?.lat != null && live.lng != null && live.locationSource !== 'LBS') {
      const meters = haversineDistanceMeters(live.lat, live.lng, event.lat, event.lng);
      const day = recordedAt.toISOString().slice(0, 10);
      await this.store.incrementDailyDistance(enriched.vehicle.id, day, meters);
    }

    const trip = await this.tripHandoff.observe({
      vehicleId: enriched.vehicle.id,
      lat: event.lat,
      lng: event.lng,
      speedKmph: event.speedKmph ?? 0,
      at: recordedAt,
    });

    await this.store.upsertLiveStatus({
      vehicleId: enriched.vehicle.id,
      organizationId: enriched.vehicle.organizationId,
      schoolId: enriched.vehicle.schoolId,
      deviceId: enriched.device.id,
      imei: event.imei,
      lat: event.lat,
      lng: event.lng,
      speedKmph: event.speedKmph ?? null,
      heading: event.heading ?? null,
      ignition: event.ignition ?? null,
      batteryVoltage: event.batteryVoltage ?? null,
      gsmSignal: event.gsmSignal ?? null,
      satellites: event.satellites ?? null,
      gpsValid: event.gpsValid !== false,
      movementState,
      recordedAt,
      tripId: trip?.trip.id ?? null,
      routeId: trip?.trip.routeId ?? null,
    });

    await this.engine.observeFix({
      organizationId: enriched.vehicle.organizationId,
      schoolId: enriched.vehicle.schoolId,
      vehicleId: enriched.vehicle.id,
      tripId: trip?.trip.id ?? null,
      lat: event.lat,
      lng: event.lng,
      speedKmph: event.speedKmph ?? 0,
      batteryVoltage: event.batteryVoltage ?? null,
      at: recordedAt,
    });

    const snapshot = {
      vehicleId: enriched.vehicle.id,
      registrationNumber: enriched.vehicle.registrationNumber,
      schoolId: enriched.vehicle.schoolId,
      imei: event.imei,
      lat: event.lat,
      lng: event.lng,
      speedKmph: event.speedKmph ?? null,
      heading: event.heading ?? null,
      ignition: event.ignition ?? null,
      batteryVoltage: event.batteryVoltage ?? null,
      gsmSignal: event.gsmSignal ?? null,
      satellites: event.satellites ?? null,
      gpsValid: event.gpsValid !== false,
      movementState,
      recordedAt: recordedAt.toISOString(),
      source: 'GPS' as const,
      accuracyM: null,
      tripId: trip?.trip.id ?? null,
      routeId: trip?.trip.routeId ?? null,
      progress: trip?.progress ?? null,
    };
    await this.redis.client.set(`vehicle:live:${enriched.vehicle.id}`, JSON.stringify(snapshot));
    await this.redis.client.set(`device:last_seen:${event.imei}`, recordedAt.toISOString());

    const stateChanged = live?.movementState !== movementState;
    const last = this.lastEmitAt.get(enriched.vehicle.id) ?? 0;
    if (!stateChanged && Date.now() - last < LIVE_THROTTLE_MS) return row;
    this.lastEmitAt.set(enriched.vehicle.id, Date.now());

    const rooms = [
      `org:${enriched.vehicle.organizationId}`,
      ...(enriched.vehicle.schoolId ? [`school:${enriched.vehicle.schoolId}`] : []),
      `vehicle:${enriched.vehicle.id}`,
      ...(trip ? [`route:${trip.trip.routeId}`] : []),
    ];

    await this.publish(enriched.vehicle.organizationId, {
      type: 'vehicle.position',
      rooms,
      data: snapshot,
    });
    if (stateChanged) {
      await this.publish(enriched.vehicle.organizationId, {
        type: 'vehicle.state',
        rooms,
        data: { vehicleId: enriched.vehicle.id, movementState, recordedAt: recordedAt.toISOString() },
      });
    }
    if (trip) {
      await this.publish(enriched.vehicle.organizationId, {
        type: 'trip.progress',
        rooms,
        data: trip.progress,
      });
    }
    return row;
  }

  private async readLbsLoop() {
    while (this.running && this.lbsGroup) {
      try {
        await this.backoffIfFailing();
        const messages = await this.lbsGroup.readNew(50, 1000);
        for (const message of messages) await this.processLbs(message);
      } catch (error) {
        if (!this.running) break;
        this.logger.warn(`lbs xreadgroup: ${(error as Error).message}`);
        await sleep(1000);
      }
    }
  }

  /**
   * Cell-tower / Wi-Fi scan → approximate position. Acknowledged once handled
   * (located, skipped, or not locatable). A transient lookup error (rate limit,
   * provider outage) leaves it pending for retry, without slowing the GPS loop.
   */
  private async processLbs(message: StreamMessage) {
    const group = this.lbsGroup!;
    let raw: unknown;
    try {
      raw = JSON.parse(message.data ?? '');
    } catch {
      await group.deadLetter(message, 'unparseable JSON');
      return;
    }
    try {
      await this.handleLbs(raw);
      await group.ack([message.id]);
    } catch (error) {
      if (!(error instanceof TransientLocateError)) this.recordFailure();
      this.logger.warn(`lbs ${message.id} will be retried: ${(error as Error).message}`);
    }
  }

  private async handleLbs(raw: unknown) {
    if (!this.lbsLocator || !raw || typeof raw !== 'object') return;
    const event = raw as {
      imei?: unknown;
      deviceTime?: unknown;
      isHistorical?: unknown;
      radio?: unknown;
      mcc?: unknown;
      mnc?: unknown;
      cells?: unknown;
      wifi?: unknown;
    };
    if (typeof event.imei !== 'string' || typeof event.deviceTime !== 'string') return;
    if (event.radio !== 'gsm' && event.radio !== 'lte') return;
    if (typeof event.mcc !== 'number' || typeof event.mnc !== 'number') return;
    if (!Array.isArray(event.cells) || !Array.isArray(event.wifi)) return;
    // Old scans would only fill in history at a cost; positions are about "where is it now".
    if (event.isHistorical === true) return;

    const recordedAt = new Date(event.deviceTime);
    if (Number.isNaN(recordedAt.getTime())) return;
    const enriched = await this.enrich(event.imei);
    if (!enriched) return;
    const vehicleId = enriched.vehicle.id;

    const live = await this.store.findLiveStatus(vehicleId);
    if (live?.recordedAt && live.recordedAt >= recordedAt) return; // we already know something newer
    const gpsFreshMs = (this.config.get<number>('lbs.gpsFreshSeconds') ?? 300) * 1000;
    if (live?.recordedAt && live.locationSource !== 'LBS' && recordedAt.getTime() - live.recordedAt.getTime() < gpsFreshMs) {
      return; // a recent GPS fix beats a cell-tower estimate
    }
    const throttleKey = `lbs:last:${vehicleId}`;
    if (await this.redis.client.get(throttleKey)) return;

    const scan: LbsScanInput = {
      radio: event.radio,
      mcc: event.mcc,
      mnc: event.mnc,
      cells: event.cells as LbsScanInput['cells'],
      wifi: event.wifi as LbsScanInput['wifi'],
    };
    const result = await this.lbsLocator.locate(scan);
    if (result.kind === 'unavailable') return;
    const minInterval = this.config.get<number>('lbs.minIntervalSeconds') ?? 120;
    if (minInterval > 0) await this.redis.client.set(throttleKey, '1', 'EX', minInterval);
    if (result.kind !== 'found') return;

    const movementState = live && live.movementState !== 'OFFLINE' ? live.movementState : 'STOPPED';
    await this.store.insertPositions([
      {
        id: randomUUID(),
        organizationId: enriched.vehicle.organizationId,
        vehicleId,
        deviceId: enriched.device.id,
        recordedAt,
        lat: result.lat,
        lng: result.lng,
        speedKmph: null,
        heading: null,
        satellites: null,
        gpsValid: false,
        ignition: live?.ignition ?? null,
        batteryVoltage: live?.batteryVoltage ?? null,
        gsmSignal: live?.gsmSignal ?? null,
        isHistorical: false,
        movementState,
        source: 'LBS',
        accuracyM: result.accuracyM,
      },
    ]);
    await this.store.upsertLiveStatus({
      vehicleId,
      organizationId: enriched.vehicle.organizationId,
      schoolId: enriched.vehicle.schoolId,
      deviceId: enriched.device.id,
      imei: event.imei,
      lat: result.lat,
      lng: result.lng,
      speedKmph: null,
      heading: null,
      ignition: live?.ignition ?? null,
      batteryVoltage: live?.batteryVoltage ?? null,
      gsmSignal: live?.gsmSignal ?? null,
      satellites: null,
      gpsValid: false,
      movementState,
      recordedAt,
      tripId: live?.tripId ?? null,
      routeId: live?.routeId ?? null,
      locationSource: 'LBS',
      accuracyM: result.accuracyM,
    });
    // Not fed to trips, distance or speed alerts: an estimate this coarse would mislead them.
    const snapshot = {
      vehicleId,
      registrationNumber: enriched.vehicle.registrationNumber,
      schoolId: enriched.vehicle.schoolId,
      imei: event.imei,
      lat: result.lat,
      lng: result.lng,
      speedKmph: null,
      heading: null,
      ignition: live?.ignition ?? null,
      batteryVoltage: live?.batteryVoltage ?? null,
      gsmSignal: live?.gsmSignal ?? null,
      satellites: null,
      gpsValid: false,
      movementState,
      recordedAt: recordedAt.toISOString(),
      source: 'LBS' as const,
      accuracyM: result.accuracyM,
      tripId: live?.tripId ?? null,
      routeId: live?.routeId ?? null,
      progress: null,
    };
    await this.redis.client.set(`vehicle:live:${vehicleId}`, JSON.stringify(snapshot));
    await this.publish(enriched.vehicle.organizationId, {
      type: 'vehicle.position',
      rooms: [
        `org:${enriched.vehicle.organizationId}`,
        ...(enriched.vehicle.schoolId ? [`school:${enriched.vehicle.schoolId}`] : []),
        `vehicle:${vehicleId}`,
        ...(live?.routeId ? [`route:${live.routeId}`] : []),
      ],
      data: snapshot,
    });
  }

  private async readAlarmLoop() {
    while (this.running && this.alarmGroup) {
      try {
        await this.backoffIfFailing();
        const messages = await this.alarmGroup.readNew(50, 1000);
        for (const message of messages) await this.processAlarm(message);
      } catch (error) {
        if (!this.running) break;
        this.logger.warn(`alarm xreadgroup: ${(error as Error).message}`);
        await sleep(1000);
      }
    }
  }

  /** Alarms are acknowledged once the alert engine has handled them; failures are retried. */
  private async processAlarm(message: StreamMessage) {
    const group = this.alarmGroup!;
    let raw: unknown;
    try {
      raw = JSON.parse(message.data ?? '');
    } catch {
      await group.deadLetter(message, 'unparseable JSON');
      return;
    }
    try {
      await this.handleAlarm(raw);
      this.recordSuccess();
      await group.ack([message.id]);
    } catch (error) {
      this.recordFailure();
      this.logger.warn(`alarm ${message.id} will be retried: ${(error as Error).message}`);
    }
  }

  private async handleAlarm(raw: unknown) {
    if (!raw || typeof raw !== 'object') return;
    const event = raw as {
      imei?: string;
      protocol?: string;
      alarmCode?: number;
      alarmName?: string;
      lat?: number | null;
      lng?: number | null;
    };
    if (!event.imei || typeof event.alarmCode !== 'number') return;
    const enriched = await this.enrich(event.imei);
    if (!enriched) return;
    const live = await this.store.findLiveStatus(enriched.vehicle.id);
    await this.engine.observeAlarm({
      organizationId: enriched.vehicle.organizationId,
      schoolId: enriched.vehicle.schoolId,
      vehicleId: enriched.vehicle.id,
      tripId: live?.tripId ?? null,
      // Alarm packets without a fix (e.g. Zhongxun 0x99 SOS on a fresh connection) fall back to the vehicle's last known position.
      lat: typeof event.lat === 'number' ? event.lat : (live?.lat ?? null),
      lng: typeof event.lng === 'number' ? event.lng : (live?.lng ?? null),
      alarmCode: event.alarmCode,
      protocol: typeof event.protocol === 'string' ? event.protocol : null,
      alarmName: typeof event.alarmName === 'string' ? event.alarmName : null,
    });
  }

  private async enrich(imei: string): Promise<{ vehicle: TelemetryVehicle; device: { id: string } } | null> {
    let vehicleId = await this.redis.client.get(`imei:vehicle:${imei}`);
    const device = await this.store.findDeviceByImei(imei);
    if (!device) return null;

    if (!vehicleId) {
      const install = await this.store.findActiveInstallByDevice(device.id);
      if (!install) return null;
      vehicleId = install.vehicleId;
      await this.redis.client.set(`imei:vehicle:${imei}`, vehicleId);
    }

    const vehicle = await this.store.findVehicleById(vehicleId);
    if (!vehicle) return null;
    return { vehicle, device };
  }

  /** Inserts the pending batch, then acknowledges its messages. Never runs twice at once. */
  private async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.flushBatch().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async flushBatch() {
    const batch = this.pending.splice(0, this.pending.length);
    if (!batch.length) return;
    try {
      await this.store.insertPositions(batch.map((item) => item.row));
    } catch (error) {
      // Nothing is acknowledged, so every message in the batch is redelivered
      // after RECLAIM_IDLE_MS. Let those retries through the deduper.
      for (const { row } of batch) this.deduper.forget(row.deviceId, row.recordedAt.toISOString());
      this.recordFailure();
      this.logger.warn(`insert of ${batch.length} positions failed, will be retried: ${(error as Error).message}`);
      return;
    }
    this.recordSuccess();
    // If this ack fails the rows are already saved; redelivery hits ON CONFLICT DO NOTHING.
    await this.positionGroup?.ack(batch.map((item) => item.messageId));
  }

  /**
   * Redelivers messages stuck pending for RECLAIM_IDLE_MS (failed handling,
   * failed insert, or a crashed worker) and dead-letters those that failed
   * MAX_DELIVERIES times. Skipped while failures are ongoing, so an outage
   * doesn't use up delivery attempts.
   */
  private async reclaim() {
    if (!this.running || this.consecutiveFailures > 0) return;
    if (this.positionGroup) {
      const result = await this.positionGroup.reclaim(RECLAIM_IDLE_MS, MAX_DELIVERIES);
      this.logReclaim(STREAM, result);
      for (const message of result.retry) await this.processPosition(message);
    }
    if (this.alarmGroup) {
      const result = await this.alarmGroup.reclaim(RECLAIM_IDLE_MS, MAX_DELIVERIES);
      this.logReclaim(ALARM_STREAM, result);
      for (const message of result.retry) await this.processAlarm(message);
    }
    if (this.lbsGroup) {
      const result = await this.lbsGroup.reclaim(RECLAIM_IDLE_MS, MAX_DELIVERIES);
      this.logReclaim(LBS_STREAM, result);
      for (const message of result.retry) await this.processLbs(message);
    }
  }

  private logReclaim(stream: string, result: { retry: unknown[]; deadLettered: number; vanished: number }) {
    if (result.retry.length) this.logger.log(`${stream}: retrying ${result.retry.length} pending message(s)`);
    if (result.deadLettered) {
      this.logger.error(`${stream}: moved ${result.deadLettered} message(s) to ${stream}.dead after ${MAX_DELIVERIES} failed deliveries`);
    }
    if (result.vanished) this.logger.warn(`${stream}: ${result.vanished} pending message(s) were trimmed before they could be retried`);
  }

  private recordFailure() {
    this.consecutiveFailures += 1;
  }

  private recordSuccess() {
    this.consecutiveFailures = 0;
  }

  private async backoffIfFailing() {
    if (this.consecutiveFailures === 0) return;
    await sleep(Math.min(1000 * 2 ** (this.consecutiveFailures - 1), MAX_BACKOFF_MS));
  }

  private async markOffline() {
    const stale = await this.store.findStaleLiveStatuses(new Date(Date.now() - OFFLINE_MS));

    for (const row of stale) {
      await this.store.markLiveOffline(row.vehicleId);
      await this.publish(row.organizationId, {
        type: 'vehicle.state',
        rooms: [
          `org:${row.organizationId}`,
          ...(row.schoolId ? [`school:${row.schoolId}`] : []),
          `vehicle:${row.vehicleId}`,
        ],
        data: { vehicleId: row.vehicleId, movementState: 'OFFLINE', recordedAt: row.recordedAt?.toISOString() },
      });
    }
  }

  private async publish(orgId: string, payload: { type: string; rooms: string[]; data: unknown }) {
    if (!this.publisher) return;
    await this.publisher.publish(`live:${orgId}`, JSON.stringify(payload));
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
