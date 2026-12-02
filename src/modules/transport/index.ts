// Public API of the transport module: other modules import only from here.
import type { Knex } from "knex";
import type { Logger } from "pino";
import { createTransactionRunner } from "../../core/repository/index.js";
import { TripAccess } from "./trip-access.js";
import { TripScheduler } from "./trip-scheduler.js";
import { createTransportRepos } from "./transport.repos.js";

export { createTransportRouter } from "./route/index.js";
export { createTransportRepos } from "./transport.repos.js";
export type { TransportRepos } from "./transport.repos.js";
export {
  RouteStopsRepository,
  RoutesRepository,
  StopsRepository,
  TripsRepository,
} from "./repository/index.js";
export { TripAccess, assertTripAccess } from "./trip-access.js";
export type { TripAction, TripContext } from "./trip-access.js";
export { TripScheduler, TRIP_SCHEDULER_LOCK_KEY } from "./trip-scheduler.js";
export type { TickResult } from "./trip-scheduler.js";
export {
  addDays,
  dateInZone,
  todayInZone,
  wallTimeToInstant,
} from "./clock.js";
export type {
  Direction,
  Route,
  RouteStopRow,
  Stop,
  Trip,
  TripStatus,
} from "./transport.model.js";

/** Trip loading with access checks, for the passenger module's roster and attendance. */
export function createTripAccess(db: Knex): TripAccess {
  return new TripAccess(createTransportRepos(db));
}

/** The in-process trip job; server.ts starts it (never createApp, so tests stay side-effect free). */
export function createTripScheduler(
  db: Knex,
  logger: Logger,
  intervalMs: number,
): TripScheduler {
  return new TripScheduler(
    createTransactionRunner(db, createTransportRepos),
    logger,
    intervalMs,
  );
}
