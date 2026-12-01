import type { Knex } from "knex";
import type { Logger } from "pino";
import { effectiveSettings, orgDefaults } from "../site/index.js";
import type {
  DeviceAlarm,
  DeviceAlarmSink,
  ObservedStatus,
  TelemetryObserver,
  VehicleFixes,
} from "../tracking/index.js";
import { alertResolved } from "./alert-events.js";
import type { AlertRaiser } from "./alert-raiser.js";
import { createAlertRepos } from "./alert.repos.js";
import {
  mapDeviceAlarm,
  TYPE_DEFAULTS,
  type AlertType,
} from "./alert-types.js";
import {
  batteryVerdict,
  effectiveRule,
  evaluateOverspeed,
  powerVerdict,
} from "./engine.js";

const SWEEP_LOCK = "alert_engine_sweep";
const OFFLINE_BATCH = 500;
const ALARM_CATCHUP_AFTER_SECONDS = 60;
const ALARM_CATCHUP_BATCH = 100;

/**
 * The alert engine in the telemetry worker: the tracking module's
 * TelemetryObserver (overspeed from fixes, low battery / power cut from
 * gps.status.v1) and DeviceAlarmSink (SOS, power cut, tamper, geofence as
 * the tracker reports them), plus a sweep (one instance at a time, advisory
 * lock) that raises DEVICE_OFFLINE, resolves recovered trackers and picks
 * up stored alarms whose processing never finished.
 */
export class AlertEngine implements TelemetryObserver, DeviceAlarmSink {
  private timer: NodeJS.Timeout | null = null;
  private sweeping: Promise<void> | null = null;
  /** When the last sweep finished (metrics), whether or not it held the lock. */
  lastSweepAt: Date | null = null;

  constructor(
    private readonly db: Knex,
    private readonly raiser: AlertRaiser,
    private readonly logger: Logger,
    private readonly options: {
      sweepIntervalMs: number;
      offlineMaxAgeHours: number;
    },
  ) {}

  // --- telemetry -----------------------------------------------------------

  async onFixes(batch: VehicleFixes[]): Promise<void> {
    const byOrg = new Map<string, VehicleFixes[]>();
    for (const v of batch) {
      if (v.fixes.length === 0) continue;
      byOrg.set(v.orgId, [...(byOrg.get(v.orgId) ?? []), v]);
    }
    const { engine } = createAlertRepos(this.db);
    for (const [orgId, vehicles] of byOrg) {
      const contexts = await engine.overspeedContexts(
        orgId,
        vehicles.map((v) => v.vehicleId),
      );
      for (const ctx of contexts) {
        const observed = vehicles.find((v) => v.vehicleId === ctx.vehicle_id)!;
        const rule = effectiveRule("OVERSPEED", ctx.rules, ctx.site_id);
        if (!rule.enabled) continue;
        const limit =
          rule.threshold ??
          effectiveSettings(
            orgDefaults(ctx.org_settings as never),
            ctx.site_settings as never,
          ).overspeedLimitKmh;
        const previous = ctx.state ?? {
          lastFixAt: null,
          since: null,
          peakKmph: null,
          alerted: false,
        };
        const { state, triggers } = evaluateOverspeed(
          previous,
          observed.fixes,
          limit,
          rule.durationSeconds ?? TYPE_DEFAULTS.OVERSPEED.durationSeconds!,
        );
        // Nothing to remember while under the limit with no episode open.
        if (!previous.since && !state.since && triggers.length === 0) continue;
        // Raise before saving the state: if saving (or the batch) fails, the
        // redelivered fixes trigger again and the episode's dedupe key makes
        // that a no-op; saving first could lose the alert.
        for (const trigger of triggers) {
          await this.raiser.raise({
            orgId,
            vehicleId: ctx.vehicle_id,
            type: "OVERSPEED",
            source: "TELEMETRY",
            dedupeKey: `overspeed:${ctx.vehicle_id}:${trigger.since.getTime()}`,
            triggeredAt: trigger.at,
            lat: trigger.lat,
            lng: trigger.lng,
            data: {
              speedKmph: Math.round(trigger.speedKmph),
              peakKmph: Math.round(trigger.peakKmph),
              limitKmph: limit,
              durationSeconds: trigger.durationSeconds,
              since: trigger.since.toISOString(),
            },
            rule,
          });
        }
        // Compare-and-set: a replica that evaluated the same fixes concurrently loses quietly.
        await engine.saveOverspeedState(
          orgId,
          ctx.vehicle_id,
          previous.lastFixAt,
          state,
        );
      }
    }
  }

  async onStatus(statuses: ObservedStatus[]): Promise<void> {
    const { engine } = createAlertRepos(this.db);
    for (const status of statuses) {
      const resolved: string[] = [];
      const battery = await engine.rulesForVehicle(
        status.orgId,
        status.vehicleId,
        "LOW_BATTERY",
      );
      if (!battery) continue;
      const batteryRule = effectiveRule(
        "LOW_BATTERY",
        battery.rules,
        battery.site_id,
      );
      const threshold =
        batteryRule.threshold ?? TYPE_DEFAULTS.LOW_BATTERY.threshold!;
      const verdicts: [
        AlertType,
        ReturnType<typeof batteryVerdict>,
        Record<string, unknown>,
      ][] = [
        [
          "LOW_BATTERY",
          batteryVerdict(status.batteryPercent, threshold),
          {
            batteryPercent: status.batteryPercent,
            thresholdPercent: threshold,
          },
        ],
        [
          "POWER_CUT",
          powerVerdict(status.externalPower),
          { externalPower: false },
        ],
      ];
      for (const [type, verdict, data] of verdicts) {
        if (verdict === "raise") {
          await this.raiser.raise({
            orgId: status.orgId,
            vehicleId: status.vehicleId,
            type,
            source: "TELEMETRY",
            dedupeKey: `status:${type}:${status.vehicleId}:${status.statusAt.getTime()}`,
            triggeredAt: status.statusAt,
            data,
            rule: type === "LOW_BATTERY" ? batteryRule : undefined,
          });
        } else if (verdict === "resolve") {
          // The auto-resolution and its `alert.resolved` events commit together.
          const rows = await this.db.transaction(async (trx) => {
            const repos = createAlertRepos(trx);
            const done = await repos.alerts.autoResolve(
              status.orgId,
              status.vehicleId,
              type,
            );
            for (const row of done) {
              await repos.events.publish(
                alertResolved(row, {
                  at: row.resolved_at ?? status.statusAt,
                  auto: true,
                  by: null,
                }),
              );
            }
            return done;
          });
          resolved.push(...rows.map((r) => r.id));
        }
      }
      await this.raiser.announceUpdated(status.orgId, resolved);
    }
  }

  async onAlarm(alarm: DeviceAlarm): Promise<void> {
    const type = mapDeviceAlarm(alarm.protocol, alarm.alarm_code);
    if (!type || !alarm.vehicle_id) {
      await createAlertRepos(this.db).engine.markAlarmProcessed(
        alarm.organization_id,
        alarm.id,
      );
      return;
    }
    await this.raiser.raise({
      orgId: alarm.organization_id,
      vehicleId: alarm.vehicle_id,
      type,
      source: "DEVICE",
      dedupeKey: `alarm:${alarm.id}`,
      triggeredAt: new Date(alarm.device_time),
      lat: alarm.lat,
      lng: alarm.lng,
      deviceAlarmId: alarm.id,
      data: {
        alarmCode: alarm.alarm_code,
        alarmName: alarm.alarm_name,
        protocol: alarm.protocol,
      },
    });
  }

  // --- sweep ---------------------------------------------------------------

  start(): void {
    this.timer = setInterval(() => {
      if (this.sweeping) return;
      this.sweeping = this.sweep()
        .then(() => {
          this.lastSweepAt = new Date();
        })
        .catch((err: unknown) =>
          this.logger.warn({ err }, "alert sweep failed"),
        )
        .finally(() => {
          this.sweeping = null;
        });
    }, this.options.sweepIntervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.sweeping;
  }

  /**
   * One sweep, or nothing if another instance is sweeping (the old engine
   * scanned every organisation's live statuses on every replica every 30 s,
   * with a query per vehicle). Candidates come from one indexed query; each
   * raise is its own transaction.
   */
  async sweep(): Promise<{
    ran: boolean;
    offline: number;
    recovered: number;
    alarms: number;
  }> {
    const result = { ran: false, offline: 0, recovered: 0, alarms: 0 };
    let candidates: Awaited<
      ReturnType<
        ReturnType<typeof createAlertRepos>["engine"]["offlineCandidates"]
      >
    > = [];
    let recovered: { id: string; organization_id: string }[] = [];
    let alarms: DeviceAlarm[] = [];
    const d = TYPE_DEFAULTS.DEVICE_OFFLINE;
    result.ran = await createAlertRepos(this.db).engine.exclusively(
      SWEEP_LOCK,
      async (engine, trx) => {
        const rows = await engine.resolveOfflineRecovered();
        const events = createAlertRepos(trx).events;
        for (const row of rows) {
          await events.publish(
            alertResolved(row, {
              at: row.resolved_at ?? new Date(),
              auto: true,
              by: null,
            }),
          );
        }
        recovered = rows;
        candidates = await engine.offlineCandidates(
          d.durationSeconds!,
          d.durationMin!,
          this.options.offlineMaxAgeHours,
          OFFLINE_BATCH,
        );
        alarms = await engine.unprocessedAlarms(
          ALARM_CATCHUP_AFTER_SECONDS,
          ALARM_CATCHUP_BATCH,
        );
      },
    );
    if (!result.ran) return result;
    const byOrg = new Map<string, string[]>();
    for (const r of recovered) {
      byOrg.set(r.organization_id, [
        ...(byOrg.get(r.organization_id) ?? []),
        r.id,
      ]);
    }
    for (const [orgId, ids] of byOrg)
      await this.raiser.announceUpdated(orgId, ids);
    result.recovered = recovered.length;

    const now = new Date();
    for (const c of candidates) {
      const lastSeen = new Date(c.last_seen_at);
      const outcome = await this.raiser.raise({
        orgId: c.organization_id,
        vehicleId: c.vehicle_id,
        type: "DEVICE_OFFLINE",
        source: "SYSTEM",
        dedupeKey: `offline:${c.vehicle_id}:${lastSeen.getTime()}`,
        triggeredAt: now,
        lat: c.lat,
        lng: c.lng,
        data: {
          lastSeenAt: lastSeen.toISOString(),
          silentSeconds: Math.round(
            (now.getTime() - lastSeen.getTime()) / 1000,
          ),
          duringTrip: c.trip_id !== null,
        },
      });
      if (outcome.kind === "created") result.offline += 1;
    }
    for (const alarm of alarms) {
      await this.onAlarm(alarm);
      result.alarms += 1;
    }
    return result;
  }
}
