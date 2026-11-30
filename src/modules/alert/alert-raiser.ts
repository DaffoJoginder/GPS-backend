import type { Knex } from "knex";
import type { Logger } from "pino";
import {
  isEntitled,
  type EntitlementsProvider,
} from "../../core/authorization/index.js";
import type {
  RealtimeEvent,
  RealtimePublisher,
} from "../../core/realtime/index.js";
import { createPermissionHolders } from "../access/index.js";
import {
  alertEventCode,
  createNotifier,
  notificationEvents,
  type Notifier,
} from "../notification/index.js";
import {
  createTransactionRunner,
  type TransactionRunner,
} from "../../core/repository/index.js";
import { alertRaised } from "./alert-events.js";
import { toAlertView, type AlertRow, type AlertView } from "./alert.model.js";
import { createAlertRepos, type AlertRepos } from "./alert.repos.js";
import type { AlertSource, AlertType } from "./alert-types.js";
import { decideRaise, effectiveRule, type EffectiveRule } from "./engine.js";

export interface RaiseInput {
  orgId: string;
  vehicleId: string;
  type: AlertType;
  source: AlertSource;
  /** Unique per underlying event (device alarm id, client request id, episode, status time). */
  dedupeKey: string;
  triggeredAt: Date;
  lat?: number | null;
  lng?: number | null;
  data?: Record<string, unknown>;
  raisedBy?: string | null;
  deviceAlarmId?: string | null;
  /** Precomputed by the caller when it already read the rule (overspeed). */
  rule?: EffectiveRule;
}

export type RaiseOutcome =
  | { kind: "created"; alert: AlertView }
  | { kind: "existing"; alert: AlertRow }
  | { kind: "bumped"; alertId: string }
  | {
      kind: "skipped";
      reason: "disabled" | "suppressed" | "not-entitled" | "no-vehicle";
    };

/**
 * Turns an engine or field event into at most one alert, atomically with its
 * notifications:
 * - the dedupe key makes a redelivered event a no-op (returns the existing
 *   alert), so a replayed SOS can't alert or text twice;
 * - non-SOS raises for one (vehicle, type) are serialised by an advisory
 *   lock; an unresolved one is bumped, a resolved one within the cooldown
 *   suppresses (decideRaise);
 * - the alert, its `alert.raised` domain event, its inbox rows and outbox
 *   rows commit together; realtime
 *   pushes go out after the commit (best effort — clients also poll).
 */
interface RaiseRepos extends AlertRepos {
  notifier: Notifier;
}

export class AlertRaiser {
  private readonly inTransaction: TransactionRunner<RaiseRepos>;

  constructor(
    private readonly db: Knex,
    private readonly entitlements: EntitlementsProvider,
    private readonly publisher: RealtimePublisher,
    private readonly logger: Logger,
    maxAttempts: number,
  ) {
    // The alert, its inbox rows and its outbox rows commit together.
    this.inTransaction = createTransactionRunner(db, (trx) => ({
      ...createAlertRepos(trx),
      notifier: createNotifier(trx, entitlements, maxAttempts),
    }));
  }

  async raise(input: RaiseInput): Promise<RaiseOutcome> {
    if (
      !isEntitled("alert.view", await this.entitlements.forOrg(input.orgId))
    ) {
      if (input.deviceAlarmId) {
        await createAlertRepos(this.db).engine.markAlarmProcessed(
          input.orgId,
          input.deviceAlarmId,
        );
      }
      return { kind: "skipped", reason: "not-entitled" };
    }
    const events: RealtimeEvent[] = [];
    const outcome = await this.inTransaction(async (repos) => {
      const result = await this.raiseIn(repos, input, events);
      if (input.deviceAlarmId) {
        await repos.engine.markAlarmProcessed(input.orgId, input.deviceAlarmId);
      }
      return result;
    });
    await this.publish(events);
    if (outcome.kind === "created") {
      this.logger.info(
        {
          alertId: outcome.alert.id,
          type: input.type,
          severity: outcome.alert.severity,
          source: input.source,
        },
        "alert raised",
      );
    }
    return outcome;
  }

  private async raiseIn(
    repos: RaiseRepos,
    input: RaiseInput,
    events: RealtimeEvent[],
  ): Promise<RaiseOutcome> {
    const { orgId, type } = input;
    if (type !== "SOS")
      await repos.alerts.lockVehicleType(input.vehicleId, type);
    const existing = await repos.alerts.findByDedupe(orgId, input.dedupeKey);
    if (existing) return { kind: "existing", alert: existing };

    const vehicle = await repos.engine.vehicleContext(orgId, input.vehicleId);
    if (!vehicle) return { kind: "skipped", reason: "no-vehicle" };
    const rule =
      input.rule ??
      effectiveRule(
        type,
        await repos.rules.forType(orgId, type, vehicle.site_id),
        vehicle.site_id,
      );
    if (!rule.enabled) return { kind: "skipped", reason: "disabled" };

    const latest =
      type === "SOS"
        ? null
        : await repos.alerts.latestFor(orgId, input.vehicleId, type);
    const decision = decideRaise(
      type,
      latest ?? null,
      input.triggeredAt,
      rule.cooldownSeconds,
    );
    if (decision === "bump") {
      await repos.alerts.bump(orgId, latest!.id, input.triggeredAt);
      return { kind: "bumped", alertId: latest!.id };
    }
    if (decision === "suppress")
      return { kind: "skipped", reason: "suppressed" };

    const created = await repos.alerts.insertOnce(orgId, {
      organization_id: orgId,
      site_id: vehicle.site_id,
      vehicle_id: input.vehicleId,
      trip_id: vehicle.trip_id,
      route_id: vehicle.route_id,
      type,
      severity: rule.severity,
      source: input.source,
      dedupe_key: input.dedupeKey,
      device_alarm_id: input.deviceAlarmId ?? null,
      raised_by: input.raisedBy ?? null,
      lat: input.lat ?? vehicle.lat,
      lng: input.lat == null ? vehicle.lng : (input.lng ?? null),
      data: input.data ?? {},
      triggered_at: input.triggeredAt,
      last_occurred_at: input.triggeredAt,
    });
    if (!created) {
      const again = await repos.alerts.findByDedupe(orgId, input.dedupeKey);
      return { kind: "existing", alert: again! };
    }
    await repos.events.publish(alertRaised(created));

    const notified = await repos.notifier.notify({
      orgId,
      eventCode: alertEventCode(rule.severity),
      severity: rule.severity,
      siteId: vehicle.site_id,
      tripId: vehicle.trip_id,
      alertId: created.id,
      dedupeKey: `alert:${created.id}`,
      params: {
        alertType: type,
        severity: rule.severity,
        registrationNumber: vehicle.registration_number,
        siteName: vehicle.site_name,
        routeCode: vehicle.route_code,
        triggeredAt: input.triggeredAt.toISOString(),
        ...numericParams(input.data),
      },
      channels: rule.channels,
      staffPermission: "alert.view",
      includeGuardians: rule.notifyGuardians,
    });
    const view = toAlertView((await repos.alerts.view(orgId, created.id))!);
    if (notified.staffUserIds.length > 0) {
      events.push({
        type: "alert.created",
        orgId,
        rooms: notified.staffUserIds.map((id) => `user:${id}`),
        data: view,
      });
    }
    events.push(...notificationEvents(notified.notifications));
    return { kind: "created", alert: view };
  }

  /** Pushes `alert.updated` to the staff who see the alert (acknowledge, resolve, auto-resolve). */
  async announceUpdated(orgId: string, alertIds: string[]): Promise<void> {
    if (alertIds.length === 0) return;
    const repos = createAlertRepos(this.db);
    const holders = createPermissionHolders(this.db, this.entitlements);
    const events: RealtimeEvent[] = [];
    for (const row of await repos.alerts.views(orgId, alertIds)) {
      const staff = await holders.at(orgId, "alert.view", row.site_id);
      if (staff.length === 0) continue;
      events.push({
        type: "alert.updated",
        orgId,
        rooms: staff.map((u) => `user:${u.id}`),
        data: toAlertView(row),
      });
    }
    await this.publish(events);
  }

  private async publish(events: RealtimeEvent[]): Promise<void> {
    for (const event of events) {
      try {
        await this.publisher.publish(event);
      } catch (err) {
        this.logger.warn({ err, type: event.type }, "realtime publish failed");
      }
    }
  }
}

/** Numbers the inbox may show (speed, limit, battery) — never free text. */
function numericParams(data: Record<string, unknown> | undefined) {
  const out: Record<string, number> = {};
  for (const key of ["speedKmph", "limitKmph", "batteryPercent"]) {
    const value = data?.[key];
    if (typeof value === "number") out[key] = value;
  }
  return out;
}
