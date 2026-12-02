import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { Trip, TripAccess } from "../transport/index.js";
import {
  ATTENDANCE_CHUNK,
  canRecord,
  fullName,
  stateFrom,
  toProfileView,
  type AttendanceEvent,
  type AttendanceState,
  type MarkResult,
  type ProfileView,
} from "./passenger.model.js";
import type { PassengerRepos } from "./passenger.repos.js";
import type { MarkInput } from "./passenger.validation.js";

/** Marks may come from a device clock slightly ahead or from just before the start. */
const EARLY_GRACE_MS = 5 * 60_000;
const LATE_GRACE_MS = 2 * 60_000;

export interface RosterPassenger {
  id: string;
  name: string;
  externalId: string;
  profile: ProfileView;
  photoUrl: string | null;
  /**
   * An uploaded photo exists: crew fetch it from
   * GET /api/field/trips/:tripId/passengers/:passengerId/photo.
   */
  hasPhoto: boolean;
  state: AttendanceState;
}

export interface Roster {
  tripId: string;
  tripDate: string;
  status: Trip["status"];
  route: { id: string; code: string; name: string; direction: string };
  seatingCapacity: number | null;
  assigned: number;
  overCapacity: boolean;
  counts: {
    boarded: number;
    alighted: number;
    absent: number;
    pending: number;
  };
  stops: {
    stopId: string;
    sequence: number;
    name: string;
    passengers: RosterPassenger[];
  }[];
}

export interface BatchResult {
  recorded: number;
  duplicate: number;
  rejected: number;
  results: MarkResult[];
}

const isRunning = (trip: Trip) =>
  trip.status === "IN_PROGRESS" || trip.status === "COMPLETED";

/**
 * The boarding roster of a trip and attendance marks. Access is the trip's
 * (transport module): crew of the trip, or staff holding the permission at
 * the trip's site — the old roster and marks ignored SITE scope. Only
 * passengers of the trip's site can be marked.
 *
 * Marks are idempotent per (trip, passenger, event): a repeat is reported as
 * `duplicate`, never an error, so an offline queue can resend safely. A
 * batch of any accepted size (up to 2000, the old limit was 80) is handled
 * in chunks of 250, each in a transaction holding the trip row lock, so
 * concurrent batches for one trip apply in order and BOARDED/ABSENT can't
 * both win.
 */
export class AttendanceService {
  constructor(
    private readonly repos: PassengerRepos,
    private readonly transaction: TransactionRunner<PassengerRepos>,
    private readonly trips: TripAccess,
  ) {}

  async roster(actor: Actor, tripId: string): Promise<Roster> {
    const orgId = getActorOrgId(actor);
    const ctx = await this.trips.load(actor, tripId, "view");
    const { trip, route } = ctx;
    const riders = await this.repos.assignments.ridersOn(
      orgId,
      route.id,
      trip.trip_date,
    );
    const [passengers, marks] = await Promise.all([
      this.repos.passengers.findByIds(
        orgId,
        riders.map((r) => r.passenger_id),
      ),
      this.repos.attendance.eventsFor(orgId, trip.id),
    ]);
    const byId = new Map(
      passengers
        .filter((p) => p.site_id === trip.site_id)
        .map((p) => [p.id, p]),
    );
    const eventsOf = new Map<string, AttendanceEvent[]>();
    for (const m of marks) {
      eventsOf.set(m.passenger_id, [
        ...(eventsOf.get(m.passenger_id) ?? []),
        m.event,
      ]);
    }
    const groups = ctx.stops.map((s) => ({
      ...s,
      passengers: [] as RosterPassenger[],
    }));
    const groupOf = new Map(groups.map((g) => [g.stopId, g]));
    // A rider whose stop was removed from the route after the trip was generated.
    const missing = [...new Set(riders.map((r) => r.stop_id))].filter(
      (id) => !groupOf.has(id),
    );
    for (const stop of await this.repos.stops.findByIds(orgId, missing)) {
      const group = {
        stopId: stop.id,
        sequence: groups.length + 1,
        name: stop.name,
        passengers: [] as RosterPassenger[],
      };
      groups.push(group);
      groupOf.set(stop.id, group);
    }
    const counts = { boarded: 0, alighted: 0, absent: 0, pending: 0 };
    let assigned = 0;
    for (const rider of riders) {
      const p = byId.get(rider.passenger_id);
      const group = groupOf.get(rider.stop_id);
      if (!p || !group) continue;
      const state = stateFrom(eventsOf.get(p.id) ?? []);
      assigned += 1;
      if (state === "BOARDED") counts.boarded += 1;
      else if (state === "ALIGHTED") counts.alighted += 1;
      else if (state === "ABSENT") counts.absent += 1;
      else counts.pending += 1;
      group.passengers.push({
        id: p.id,
        name: fullName(p),
        externalId: p.external_id,
        profile: toProfileView(p.profile),
        photoUrl: p.photo_url,
        hasPhoto: Boolean(p.photo_file_id),
        state,
      });
    }
    for (const g of groups) {
      g.passengers.sort((a, b) => a.name.localeCompare(b.name));
    }
    return {
      tripId: trip.id,
      tripDate: trip.trip_date,
      status: trip.status,
      route: {
        id: route.id,
        code: route.code,
        name: route.name,
        direction: route.direction,
      },
      seatingCapacity: ctx.seatingCapacity,
      assigned,
      overCapacity:
        ctx.seatingCapacity !== null && assigned > ctx.seatingCapacity,
      counts,
      stops: groups,
    };
  }

  /**
   * The uploaded photo of a rider on this trip's roster (same access as the
   * roster): its file id, or null without one. A rider not on the roster
   * is 404, so the photo of any other passenger stays out of reach.
   */
  async rosterPhotoFileId(
    actor: Actor,
    tripId: string,
    passengerId: string,
  ): Promise<string | null> {
    const roster = await this.roster(actor, tripId);
    const onRoster = roster.stops.some((s) =>
      s.passengers.some((p) => p.id === passengerId),
    );
    if (!onRoster) throw new HttpError(404, MessageKey.PASSENGER_NOT_FOUND);
    const passenger = await this.repos.passengers.findById(
      getActorOrgId(actor),
      passengerId,
    );
    return passenger?.photo_file_id ?? null;
  }

  async mark(
    actor: Actor,
    tripId: string,
    mark: MarkInput,
  ): Promise<MarkResult> {
    const { results } = await this.markMany(actor, tripId, [mark]);
    const [result] = results;
    if (result.result === "rejected") {
      throw new HttpError(409, result.messageKey as MessageKey, {
        state: result.state,
      });
    }
    return result;
  }

  async markMany(
    actor: Actor,
    tripId: string,
    marks: MarkInput[],
  ): Promise<BatchResult> {
    const orgId = getActorOrgId(actor);
    const ctx = await this.trips.load(actor, tripId, "mark");
    if (!isRunning(ctx.trip)) {
      throw new HttpError(409, MessageKey.PASSENGER_TRIP_NOT_RUNNING);
    }
    const tripStops = new Set(ctx.stops.map((s) => s.stopId));
    const results: MarkResult[] = [];
    for (let i = 0; i < marks.length; i += ATTENDANCE_CHUNK) {
      const chunk = marks.slice(i, i + ATTENDANCE_CHUNK);
      results.push(
        ...(await this.transaction((repos) =>
          this.applyChunk(repos, orgId, actor, tripId, tripStops, chunk),
        )),
      );
    }
    return {
      recorded: results.filter((r) => r.result === "recorded").length,
      duplicate: results.filter((r) => r.result === "duplicate").length,
      rejected: results.filter((r) => r.result === "rejected").length,
      results,
    };
  }

  private async applyChunk(
    repos: PassengerRepos,
    orgId: string,
    actor: Actor,
    tripId: string,
    tripStops: Set<string>,
    chunk: MarkInput[],
  ): Promise<MarkResult[]> {
    const trip = await repos.trips.lockById(orgId, tripId);
    if (!trip) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    if (!isRunning(trip)) {
      throw new HttpError(409, MessageKey.PASSENGER_TRIP_NOT_RUNNING);
    }
    const ids = [...new Set(chunk.map((m) => m.passengerId))];
    const [passengers, existing] = await Promise.all([
      repos.passengers.findByIds(orgId, ids),
      repos.attendance.eventsFor(orgId, trip.id, ids),
    ]);
    const passengerOf = new Map(passengers.map((p) => [p.id, p]));
    const events = new Map<string, Set<AttendanceEvent>>(
      ids.map((id) => [id, new Set()]),
    );
    for (const e of existing) events.get(e.passenger_id)!.add(e.event);

    const now = Date.now();
    const windowStart = (trip.started_at?.getTime() ?? now) - EARLY_GRACE_MS;
    const windowEnd = (trip.ended_at?.getTime() ?? now) + LATE_GRACE_MS;
    const results: MarkResult[] = [];
    const toInsert: Parameters<typeof repos.attendance.insertNew>[1] = [];
    for (const mark of chunk) {
      const set = events.get(mark.passengerId)!;
      const result = (
        outcome: MarkResult["result"],
        messageKey: string | null = null,
      ): MarkResult => ({
        passengerId: mark.passengerId,
        event: mark.event,
        result: outcome,
        messageKey,
        state: stateFrom(set),
      });
      const passenger = passengerOf.get(mark.passengerId);
      if (
        !passenger ||
        passenger.status !== "ACTIVE" ||
        passenger.site_id !== trip.site_id
      ) {
        results.push(
          result("rejected", MessageKey.PASSENGER_ATTENDANCE_UNKNOWN_PASSENGER),
        );
        continue;
      }
      const at = mark.at ? new Date(mark.at) : new Date(now);
      if (
        at.getTime() < windowStart ||
        at.getTime() > windowEnd ||
        at.getTime() > now + LATE_GRACE_MS
      ) {
        results.push(
          result("rejected", MessageKey.PASSENGER_ATTENDANCE_OUTSIDE_WINDOW),
        );
        continue;
      }
      if (set.has(mark.event)) {
        results.push(result("duplicate"));
        continue;
      }
      if (!canRecord(stateFrom(set), mark.event)) {
        results.push(
          result(
            "rejected",
            MessageKey.PASSENGER_ATTENDANCE_INVALID_TRANSITION,
          ),
        );
        continue;
      }
      set.add(mark.event);
      toInsert.push({
        trip_id: trip.id,
        passenger_id: mark.passengerId,
        stop_id: mark.stopId && tripStops.has(mark.stopId) ? mark.stopId : null,
        event: mark.event,
        marked_at: at,
        latitude: mark.latitude ?? null,
        longitude: mark.longitude ?? null,
        marked_by: actor.userId,
      });
      results.push(result("recorded"));
    }
    const inserted = new Set(
      (await repos.attendance.insertNew(orgId, toInsert)).map(
        (r) => `${r.passenger_id}|${r.event}`,
      ),
    );
    // Under the trip lock nothing else inserts, but stay correct if it did.
    return results.map((r) =>
      r.result === "recorded" && !inserted.has(`${r.passengerId}|${r.event}`)
        ? { ...r, result: "duplicate" }
        : r,
    );
  }
}
