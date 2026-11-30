import {
  canAccessSite,
  getActorOrgId,
  type Actor,
} from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import type { Route, Trip } from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";

export type TripAction = "view" | "operate" | "manage" | "mark";

/**
 * Who may do what with one trip (the old code checked permissions but not
 * the trip's site for crew, roster and attendance):
 * - view: `trip.view` at the trip's site, or `trip.view.own` as its crew
 *   (the driver/attendant whose staff profile is linked to the caller);
 * - operate (start/end): `trip.operate` as crew, or `trip.operate` and
 *   `trip.view` at the site;
 * - manage (cancel/reassign): `trip.operate` and `trip.view` at the site —
 *   crew can't swap their own vehicle;
 * - mark (attendance): `attendance.mark` as crew, or `attendance.mark` and
 *   `trip.view` at the site.
 * Route guards have already checked that the caller holds the permission.
 */
export async function assertTripAccess(
  repos: TransportRepos,
  actor: Actor,
  trip: Trip,
  action: TripAction,
): Promise<void> {
  const atSite = (code: Parameters<typeof canAccessSite>[1]) =>
    canAccessSite(actor, code, trip.site_id);
  const crew = () =>
    repos.trips.isCrew(getActorOrgId(actor), trip.id, actor.userId);
  const holds = (code: string) => actor.permissions.has(code);

  let allowed: boolean;
  switch (action) {
    case "view":
      allowed =
        atSite("trip.view") || (holds("trip.view.own") && (await crew()));
      break;
    case "operate":
      allowed =
        holds("trip.operate") &&
        ((atSite("trip.operate") && atSite("trip.view")) || (await crew()));
      break;
    case "manage":
      allowed = atSite("trip.operate") && atSite("trip.view");
      break;
    case "mark":
      allowed =
        holds("attendance.mark") &&
        ((atSite("attendance.mark") && atSite("trip.view")) || (await crew()));
      break;
  }
  if (!allowed) {
    throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
  }
}

export interface TripContext {
  trip: Trip;
  route: Route;
  /** The trip's stops in order (copied from the route when it was generated). */
  stops: { stopId: string; sequence: number; name: string }[];
  seatingCapacity: number | null;
}

/**
 * Loads a trip for another module (the passenger module's roster and
 * attendance) after checking `action` on it. 404 for another organisation's
 * or an unknown trip.
 */
export class TripAccess {
  constructor(private readonly repos: TransportRepos) {}

  async load(
    actor: Actor,
    tripId: string,
    action: TripAction,
  ): Promise<TripContext> {
    const orgId = getActorOrgId(actor);
    const trip = await this.repos.trips.findById(orgId, tripId);
    if (!trip) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    await assertTripAccess(this.repos, actor, trip, action);
    const [route, events, vehicle] = await Promise.all([
      this.repos.routes.findById(orgId, trip.route_id),
      this.repos.stopEvents.forTrip(orgId, trip.id),
      trip.vehicle_id
        ? this.repos.vehicles.findById(orgId, trip.vehicle_id)
        : undefined,
    ]);
    if (!route) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    return {
      trip,
      route,
      stops: events.map((e) => ({
        stopId: e.stop_id,
        sequence: e.sequence,
        name: e.name,
      })),
      seatingCapacity: vehicle?.seating_capacity ?? null,
    };
  }
}
