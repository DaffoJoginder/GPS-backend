import {
  canAccessSite,
  type Actor,
  type Permission,
} from "../../core/authorization/index.js";
import type { Room } from "../../core/realtime/index.js";
import { localDate } from "./lib/geo.js";
import type { TrackingRepository } from "./repository/tracking.repository.js";

/**
 * Who may follow which vehicle, shared by the REST API and the realtime room
 * checks (review C3: the old socket rooms ignored the actor's organisation
 * for school/route rooms and let any parent join any route):
 * - `tracking.live` at a site reaches that site's vehicles; held org-wide it
 *   also reaches site-less vehicles and the `org:` room;
 * - `tracking.live.own` reaches only the vehicles of running trips the user
 *   crews or a child of theirs rides, and vehicles they're assigned to today;
 * - every lookup is inside the actor's organisation, so another org's site,
 *   vehicle or route id is simply not found.
 */
export class TrackingAccess {
  constructor(private readonly repo: TrackingRepository) {}

  /** Reach for a site-scoped permission over a vehicle's site (site-less needs org-wide). */
  static reaches(
    actor: Actor,
    permission: Permission,
    siteId: string | null,
  ): boolean {
    if (siteId) return canAccessSite(actor, permission, siteId);
    return actor.grants.get(permission)?.scope === "ORG";
  }

  async ownVehicleIds(actor: Actor, orgId: string): Promise<string[]> {
    if (!actor.permissions.has("tracking.live.own")) return [];
    const timezone = await this.repo.orgTimezone(orgId);
    return this.repo.ownVehicleIds(
      orgId,
      actor.userId,
      localDate(new Date(), timezone),
    );
  }

  async canViewVehicle(
    actor: Actor,
    orgId: string,
    vehicle: { id: string; site_id: string | null },
  ): Promise<boolean> {
    if (TrackingAccess.reaches(actor, "tracking.live", vehicle.site_id))
      return true;
    return (await this.ownVehicleIds(actor, orgId)).includes(vehicle.id);
  }

  /** The realtime RoomAuthorizer decision. */
  async canJoin(actor: Actor, room: Room): Promise<boolean> {
    const orgId = actor.orgId;
    if (actor.audience !== "tenant" || !orgId) return false;
    const live = actor.grants.get("tracking.live");
    switch (room.kind) {
      case "org":
        return room.id === orgId && live?.scope === "ORG";
      case "site":
        return (
          canAccessSite(actor, "tracking.live", room.id) &&
          (await this.repo.siteExists(orgId, room.id))
        );
      case "vehicle": {
        const vehicle = await this.repo.vehicleRef(orgId, room.id);
        return vehicle ? this.canViewVehicle(actor, orgId, vehicle) : false;
      }
      case "route": {
        const route = await this.repo.routeRef(orgId, room.id);
        if (!route) return false;
        if (canAccessSite(actor, "tracking.live", route.site_id)) return true;
        if (!actor.permissions.has("tracking.live.own")) return false;
        const timezone = await this.repo.orgTimezone(orgId);
        return this.repo.ownsRunningRoute(
          orgId,
          actor.userId,
          route.id,
          localDate(new Date(), timezone),
        );
      }
      default:
        // Personal rooms (user:) are the notification module's.
        return false;
    }
  }
}
