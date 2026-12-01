import type { Logger } from "pino";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { addDays, dateInZone, isKnownZone } from "./clock.js";
import { tripEnded, tripMissed } from "./trip-events.js";
import { generateTrips } from "./trip-generation.js";
import {
  AUTO_END_AFTER_MINUTES,
  MISSED_AFTER_MINUTES,
} from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";

/** pg advisory lock key of the trip scheduler (any constant unique to this job). */
export const TRIP_SCHEDULER_LOCK_KEY = 5_050_001;

export interface TickResult {
  /** False when another instance held the lock, so this one did nothing. */
  ran: boolean;
  created: number;
  missed: number;
  autoEnded: number;
}

/**
 * The in-process trip job, run every `intervalMs` on every API instance:
 *  1. SCHEDULED trips 60 min past their planned start become MISSED;
 *  2. IN_PROGRESS trips 2 h past their planned end are completed;
 *     (each emits `trip.missed` / `trip.ended` in the same transaction);
 *  3. every active site gets its trips for today and tomorrow (site time
 *     zone) — catching up after downtime instead of firing only at 00:30.
 * Safe with several instances: the whole tick runs in one transaction that
 * first takes `pg_try_advisory_xact_lock`; an instance that doesn't get it
 * skips the tick. Each step is idempotent anyway (conditional UPDATEs,
 * UNIQUE (route_id, trip_date)), so a lock lost mid-way can't double up.
 */
export class TripScheduler {
  private timer: NodeJS.Timeout | undefined;
  private running = false;
  /** When the last tick finished without error (metrics), whether or not it held the lock. */
  lastRunAt: Date | null = null;

  constructor(
    private readonly transaction: TransactionRunner<TransportRepos>,
    private readonly logger: Logger,
    private readonly intervalMs: number,
  ) {}

  start(): void {
    if (this.timer) return;
    const run = () => {
      if (this.running) return;
      this.running = true;
      this.tick()
        .then((result) => {
          this.lastRunAt = new Date();
          if (
            result.ran &&
            (result.created || result.missed || result.autoEnded)
          ) {
            this.logger.info(result, "trip scheduler tick");
          }
        })
        .catch((err: unknown) =>
          this.logger.error({ err }, "trip scheduler tick failed"),
        )
        .finally(() => {
          this.running = false;
        });
    };
    this.timer = setInterval(run, this.intervalMs);
    this.timer.unref();
    setTimeout(run, 5_000).unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async tick(now: Date = new Date()): Promise<TickResult> {
    return this.transaction(async (repos) => {
      if (!(await repos.schedule.tryLock(TRIP_SCHEDULER_LOCK_KEY))) {
        return { ran: false, created: 0, missed: 0, autoEnded: 0 };
      }
      const missedTrips = await repos.trips.markMissedAcrossOrgs(
        new Date(now.getTime() - MISSED_AFTER_MINUTES * 60_000),
        MessageKey.TRANSPORT_TRIP_MISSED,
      );
      const endedTrips = await repos.trips.autoEndAcrossOrgs(
        new Date(now.getTime() - AUTO_END_AFTER_MINUTES * 60_000),
        now,
        MessageKey.TRANSPORT_TRIP_AUTO_ENDED,
      );
      // Same transaction as the transitions: a rolled-back tick emits nothing.
      for (const trip of missedTrips) {
        await repos.events.publish(tripMissed(trip, now));
      }
      for (const trip of endedTrips) {
        await repos.events.publish(tripEnded(trip, null, true));
      }
      const missed = missedTrips.length;
      const autoEnded = endedTrips.length;
      // Sites of one organisation that share "today" are generated together.
      const groups = new Map<
        string,
        { orgId: string; today: string; siteIds: string[] }
      >();
      for (const site of await repos.schedule.activeSitesAcrossOrgs()) {
        const zone = isKnownZone(site.timezone) ? site.timezone : "UTC";
        const today = dateInZone(now, zone);
        const key = `${site.organization_id}|${today}`;
        const group = groups.get(key) ?? {
          orgId: site.organization_id,
          today,
          siteIds: [],
        };
        group.siteIds.push(site.site_id);
        groups.set(key, group);
      }
      let created = 0;
      for (const { orgId, today, siteIds } of groups.values()) {
        const result = await generateTrips(
          repos,
          orgId,
          siteIds,
          today,
          addDays(today, 1),
        );
        created += result.created;
      }
      return { ran: true, created, missed, autoEnded };
    });
  }
}
