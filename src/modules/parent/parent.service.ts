import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { effectiveSettings, orgDefaults } from "../site/index.js";
import type { LiveVehicleReader } from "../tracking/index.js";
import { addDays, dateInZone } from "../transport/index.js";
import {
  HISTORY_MAX_TRIPS,
  NEXT_TRIP_DAYS,
  childName,
  pickCurrentTrip,
  toLegs,
  toTripSummary,
  type ChildDetail,
  type ChildLive,
  type ChildRow,
  type ChildTripRow,
  type ChildTripSummary,
  type ChildView,
  type LegRow,
} from "./parent.model.js";
import type { ParentRepository } from "./repository/parent.repository.js";

/**
 * The parent portal: a guardian's own children, the trip each rides now (or
 * next), its stop progress (stops reached of total, no ETA), the vehicle's
 * live position only while that trip is IN_PROGRESS, recent trips and the
 * child's boarding marks. A child is found only through the caller's own
 * guardian link inside their organisation, so another parent's child, an
 * unknown id and another organisation's child all answer 404. The driver's
 * phone is sent only where the site's effective `showDriverPhone` is on.
 */
export class ParentService {
  constructor(
    private readonly repo: ParentRepository,
    private readonly live: LiveVehicleReader,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async today(orgId: string): Promise<string> {
    const zone = await this.repo.orgTimezone(orgId);
    try {
      return dateInZone(this.now(), zone);
    } catch {
      return dateInZone(this.now(), "UTC");
    }
  }

  private async requireChild(
    actor: Actor,
    passengerId: string,
  ): Promise<{ orgId: string; child: ChildRow }> {
    const orgId = getActorOrgId(actor);
    const child = await this.repo.child(orgId, actor.userId, passengerId);
    if (!child) throw new HttpError(404, MessageKey.PARENT_CHILD_NOT_FOUND);
    return { orgId, child };
  }

  private async currentTrip(
    orgId: string,
    childId: string,
    today: string,
  ): Promise<ChildTripRow | undefined> {
    const rows = await this.repo.aroundToday(
      orgId,
      childId,
      today,
      addDays(today, NEXT_TRIP_DAYS),
    );
    return pickCurrentTrip(rows, today);
  }

  private async summary(
    orgId: string,
    childId: string,
    trip: ChildTripRow | undefined,
  ): Promise<ChildTripSummary | null> {
    if (!trip) return null;
    const attendance = await this.repo.attendance(orgId, childId, [trip.id]);
    return toTripSummary(trip, attendance);
  }

  private view(
    child: ChildRow,
    legs: LegRow | undefined,
    trip: ChildTripSummary | null,
  ): ChildView {
    return {
      id: child.id,
      name: childName(child),
      site: { id: child.site_id, name: child.site_name },
      profile: {
        grade: child.profile?.grade ?? null,
        section: child.profile?.section ?? null,
      },
      photoUrl: child.photo_url,
      relation: child.relation,
      ...toLegs(legs),
      trip,
    };
  }

  async children(actor: Actor): Promise<ChildView[]> {
    const orgId = getActorOrgId(actor);
    const today = await this.today(orgId);
    const children = await this.repo.children(orgId, actor.userId);
    const legs = await this.repo.legs(
      orgId,
      children.map((c) => c.id),
      today,
    );
    return Promise.all(
      children.map(async (child) => {
        const trip = await this.currentTrip(orgId, child.id, today);
        return this.view(
          child,
          legs.get(child.id),
          await this.summary(orgId, child.id, trip),
        );
      }),
    );
  }

  async child(actor: Actor, passengerId: string): Promise<ChildDetail> {
    const { orgId, child } = await this.requireChild(actor, passengerId);
    const today = await this.today(orgId);
    const [legs, trip] = await Promise.all([
      this.repo.legs(orgId, [child.id], today),
      this.currentTrip(orgId, child.id, today),
    ]);
    const [summary, stops, settings] = await Promise.all([
      this.summary(orgId, child.id, trip),
      trip ? this.repo.stopEvents(orgId, trip.id) : Promise.resolve([]),
      trip
        ? this.repo.settings(orgId, trip.site_id)
        : Promise.resolve(undefined),
    ]);
    const showPhone = settings
      ? effectiveSettings(
          orgDefaults(settings.default_settings),
          settings.settings,
        ).showDriverPhone
      : false;
    return {
      ...this.view(child, legs.get(child.id), summary),
      stops: stops.map((s) => ({
        stopId: s.stop_id,
        sequence: s.sequence,
        name: s.name,
        latitude: s.latitude,
        longitude: s.longitude,
        status: s.status,
        arrivedAt: s.arrived_at?.toISOString() ?? null,
        departedAt: s.departed_at?.toISOString() ?? null,
        isChildStop: s.stop_id === trip?.child_stop_id,
      })),
      driver:
        trip?.driver_name != null
          ? {
              name: trip.driver_name,
              phone: showPhone ? trip.driver_phone : null,
            }
          : null,
    };
  }

  /** The vehicle of the child's running trip; 409 when no trip of theirs is in progress. */
  async childLive(actor: Actor, passengerId: string): Promise<ChildLive> {
    const { orgId, child } = await this.requireChild(actor, passengerId);
    const today = await this.today(orgId);
    const trip = await this.currentTrip(orgId, child.id, today);
    if (!trip || trip.status !== "IN_PROGRESS" || !trip.vehicle_id) {
      throw new HttpError(409, MessageKey.PARENT_TRIP_NOT_IN_PROGRESS);
    }
    const vehicle = await this.live.vehicle(orgId, trip.vehicle_id);
    if (!vehicle) {
      throw new HttpError(409, MessageKey.PARENT_TRIP_NOT_IN_PROGRESS);
    }
    return {
      tripId: trip.id,
      vehicleId: vehicle.vehicleId,
      registrationNumber: vehicle.registrationNumber,
      position: vehicle.position,
      movementState: vehicle.movementState,
      online: vehicle.online,
      lastSeenAt: vehicle.lastSeenAt,
      progress: {
        reached: trip.reached,
        total: trip.total,
        nextStopName:
          vehicle.trip?.id === trip.id ? vehicle.trip.nextStopName : null,
      },
    };
  }

  /** The child's trips over the last `days` days (newest first, at most 40). */
  async history(
    actor: Actor,
    passengerId: string,
    days: number,
  ): Promise<ChildTripSummary[]> {
    const { orgId, child } = await this.requireChild(actor, passengerId);
    const today = await this.today(orgId);
    const trips = await this.repo.history(
      orgId,
      child.id,
      addDays(today, -(days - 1)),
      today,
      HISTORY_MAX_TRIPS,
    );
    const attendance = await this.repo.attendance(
      orgId,
      child.id,
      trips.map((t) => t.id),
    );
    return trips.map((t) => toTripSummary(t, attendance));
  }
}
