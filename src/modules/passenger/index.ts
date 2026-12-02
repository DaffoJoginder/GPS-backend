// Public API of the passenger module: other modules import only from here.
import type { Knex } from "knex";
import type { Actor } from "../../core/authorization/index.js";
import { createTransactionRunner } from "../../core/repository/index.js";
import { createTripAccess } from "../transport/index.js";
import { AttendanceService, type Roster } from "./attendance.service.js";
import { createPassengerRepos } from "./passenger.repos.js";

export { createPassengerRouter } from "./route/index.js";
export { createPassengerRepos } from "./passenger.repos.js";
export type { PassengerRepos } from "./passenger.repos.js";
export type {
  Passenger,
  PassengerStatus,
  AttendanceEvent,
  AttendanceState,
} from "./passenger.model.js";
export type { Roster, RosterPassenger } from "./attendance.service.js";
export { TripGuardians } from "./repository/index.js";
export type { TripGuardian } from "./repository/index.js";

/** A trip's boarding roster with the same access rule as GET /api/trips/:id/roster (the field app). */
export interface TripRosterReader {
  roster(actor: Actor, tripId: string): Promise<Roster>;
  /** File id of a roster rider's uploaded photo (null: none); 404 for a rider not on the roster. */
  rosterPhotoFileId(
    actor: Actor,
    tripId: string,
    passengerId: string,
  ): Promise<string | null>;
}

export function createTripRosterReader(db: Knex): TripRosterReader {
  const service = new AttendanceService(
    createPassengerRepos(db),
    createTransactionRunner(db, createPassengerRepos),
    createTripAccess(db),
  );
  return {
    roster: (actor, tripId) => service.roster(actor, tripId),
    rosterPhotoFileId: (actor, tripId, passengerId) =>
      service.rosterPhotoFileId(actor, tripId, passengerId),
  };
}
