import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
} from "../../core/authorization/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import type { TransactionRunner } from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { daysBetween, todayInZone } from "./clock.js";
import { assertTripAccess, type TripAction } from "./trip-access.js";
import { tripCancelled, tripEnded, tripStarted } from "./trip-events.js";
import { generateTrips } from "./trip-generation.js";
import {
  MAX_GENERATE_DAYS,
  OPEN_TRIP_STATUSES,
  type GenerateResult,
  type NamedRef,
  type SiteRef,
  type Trip,
  type TripDetail,
  type TripListItem,
} from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";
import type {
  CancelTripBody,
  GenerateTripsBody,
  ReassignTripBody,
} from "./transport.validation.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Trips: list by date, generate from route schedules, and the lifecycle. */
export class TripsService {
  constructor(
    private readonly repos: TransportRepos,
    private readonly transaction: TransactionRunner<TransportRepos>,
  ) {}

  private async load(
    actor: Actor,
    id: string,
    action: TripAction,
  ): Promise<{ orgId: string; trip: Trip }> {
    const orgId = getActorOrgId(actor);
    const trip = await this.repos.trips.findById(orgId, id);
    if (!trip) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    await assertTripAccess(this.repos, actor, trip, action);
    return { orgId, trip };
  }

  private async items(orgId: string, trips: Trip[]): Promise<TripListItem[]> {
    const unique = (ids: (string | null)[]) => [
      ...new Set(ids.filter((id): id is string => id !== null)),
    ];
    const [sites, routes, vehicles, staff] = await Promise.all([
      this.repos.sites.findByIds(orgId, unique(trips.map((t) => t.site_id))),
      this.repos.routes.findByIds(orgId, unique(trips.map((t) => t.route_id))),
      this.repos.vehicles.findByIds(
        orgId,
        unique(trips.map((t) => t.vehicle_id)),
      ),
      this.repos.staff.findByIds(
        orgId,
        unique(trips.flatMap((t) => [t.driver_staff_id, t.attendant_staff_id])),
      ),
    ]);
    const siteOf = new Map<string, SiteRef>(
      sites.map((s) => [
        s.id,
        { id: s.id, name: s.name, timezone: s.timezone },
      ]),
    );
    const routeOf = new Map(routes.map((r) => [r.id, r]));
    const vehicleOf = new Map(vehicles.map((v) => [v.id, v]));
    const staffOf = new Map(staff.map((s) => [s.id, s]));
    const person = (id: string | null): NamedRef | null => {
      const s = id ? staffOf.get(id) : undefined;
      return s ? { id: s.id, name: s.name } : null;
    };
    return trips.map((trip) => {
      const route = routeOf.get(trip.route_id)!;
      const vehicle = trip.vehicle_id
        ? vehicleOf.get(trip.vehicle_id)
        : undefined;
      return {
        id: trip.id,
        tripDate: trip.trip_date,
        status: trip.status,
        site: siteOf.get(trip.site_id) ?? {
          id: trip.site_id,
          name: "",
          timezone: "",
        },
        route: {
          id: route.id,
          code: route.code,
          name: route.name,
          shift: route.shift,
          direction: route.direction,
        },
        vehicle: vehicle
          ? { id: vehicle.id, registrationNumber: vehicle.registration_number }
          : null,
        driver: person(trip.driver_staff_id),
        attendant: person(trip.attendant_staff_id),
        plannedStart: trip.planned_start.toISOString(),
        plannedEnd: trip.planned_end.toISOString(),
        startedAt: trip.started_at?.toISOString() ?? null,
        endedAt: trip.ended_at?.toISOString() ?? null,
        note: trip.note,
        cancelReason: trip.cancel_reason,
      };
    });
  }

  private async toDetail(orgId: string, trip: Trip): Promise<TripDetail> {
    const [[item], events] = await Promise.all([
      this.items(orgId, [trip]),
      this.repos.stopEvents.forTrip(orgId, trip.id),
    ]);
    return {
      ...item,
      stops: events.map((e) => ({
        stopId: e.stop_id,
        sequence: e.sequence,
        name: e.name,
        latitude: e.latitude,
        longitude: e.longitude,
        radiusMeters: e.radius_meters,
        scheduledAt: e.scheduled_at.toISOString(),
        arrivedAt: e.arrived_at?.toISOString() ?? null,
        departedAt: e.departed_at?.toISOString() ?? null,
        delaySeconds: e.delay_seconds,
        status: e.status,
      })),
    };
  }

  /** Today in the organisation's time zone (the default trip list date). */
  private async orgToday(orgId: string): Promise<string> {
    const org = await this.repos.orgs.findById(orgId);
    return todayInZone(org?.timezone);
  }

  /**
   * Trips on one date. `trip.view` lists the sites in scope; holding only
   * `trip.view.own` lists the trips the caller crews.
   */
  async list(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<TripListItem>> {
    const orgId = getActorOrgId(actor);
    const requested = query.filters.date?.[0];
    if (requested !== undefined && !ISO_DATE.test(requested)) {
      throw new HttpError(400, MessageKey.TRANSPORT_INVALID_REQUEST);
    }
    const date = requested ?? (await this.orgToday(orgId));
    const viewer = actor.permissions.has("trip.view");
    const { data, total } = await this.repos.trips.paginateTrips(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      date,
      siteIds: query.filters.siteId,
      routeIds: query.filters.routeId,
      statuses: query.filters.status,
      visibleSiteIds: viewer ? siteFilter(actor, "trip.view") : null,
      crewUserId: viewer ? undefined : actor.userId,
    });
    return toListResult(
      await this.items(orgId, data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<TripDetail> {
    const { orgId, trip } = await this.load(actor, id, "view");
    return this.toDetail(orgId, trip);
  }

  /** Generates trips for a date range at one site, or every site where the caller manages routes. */
  async generate(
    actor: Actor,
    body: GenerateTripsBody,
  ): Promise<GenerateResult> {
    const orgId = getActorOrgId(actor);
    const span = daysBetween(body.from, body.to);
    if (span < 0 || span >= MAX_GENERATE_DAYS) {
      throw new HttpError(400, MessageKey.TRANSPORT_GENERATE_RANGE_INVALID, {
        maxDays: MAX_GENERATE_DAYS,
      });
    }
    let siteIds: string[] | null;
    if (body.siteId) {
      assertSiteAccess(actor, "route.manage", body.siteId);
      if (!(await this.repos.sites.findById(orgId, body.siteId))) {
        throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
      }
      siteIds = [body.siteId];
    } else {
      siteIds = siteFilter(actor, "route.manage");
    }
    return this.transaction((repos) =>
      generateTrips(repos, orgId, siteIds, body.from, body.to),
    );
  }

  /** The conflict to report when a conditional transition found the trip elsewhere. */
  private async conflict(orgId: string, id: string): Promise<never> {
    const current = await this.repos.trips.findById(orgId, id);
    if (!current) throw new HttpError(404, MessageKey.TRANSPORT_TRIP_NOT_FOUND);
    if (current.status === "SCHEDULED") {
      throw new HttpError(409, MessageKey.TRANSPORT_TRIP_NOT_IN_PROGRESS);
    }
    if (current.status === "IN_PROGRESS") {
      throw new HttpError(409, MessageKey.TRANSPORT_TRIP_NOT_SCHEDULED);
    }
    throw new HttpError(409, MessageKey.TRANSPORT_TRIP_ALREADY_ENDED);
  }

  async start(actor: Actor, id: string): Promise<TripDetail> {
    const { orgId, trip } = await this.load(actor, id, "operate");
    if (trip.status === "SCHEDULED" && !trip.vehicle_id) {
      throw new HttpError(409, MessageKey.TRANSPORT_TRIP_NO_VEHICLE);
    }
    // The transition and its domain event commit together.
    const started = await this.transaction(async (repos) => {
      const row = await repos.trips.transition(orgId, trip.id, ["SCHEDULED"], {
        status: "IN_PROGRESS",
        started_at: new Date(),
      });
      if (row) await repos.events.publish(tripStarted(row, actor.userId));
      return row;
    });
    if (!started) return this.conflict(orgId, trip.id);
    return this.toDetail(orgId, started);
  }

  async end(actor: Actor, id: string): Promise<TripDetail> {
    const { orgId, trip } = await this.load(actor, id, "operate");
    const ended = await this.transaction(async (repos) => {
      const row = await repos.trips.transition(
        orgId,
        trip.id,
        ["IN_PROGRESS"],
        { status: "COMPLETED", ended_at: new Date() },
      );
      if (row) await repos.events.publish(tripEnded(row, actor.userId, false));
      return row;
    });
    if (!ended) return this.conflict(orgId, trip.id);
    return this.toDetail(orgId, ended);
  }

  async cancel(
    actor: Actor,
    id: string,
    body: CancelTripBody,
  ): Promise<TripDetail> {
    const { orgId, trip } = await this.load(actor, id, "manage");
    const cancelled = await this.transaction(async (repos) => {
      const row = await repos.trips.transition(
        orgId,
        trip.id,
        OPEN_TRIP_STATUSES,
        {
          status: "CANCELLED",
          ended_at: new Date(),
          cancel_reason: body.reason ?? null,
        },
      );
      if (row) await repos.events.publish(tripCancelled(row, actor.userId));
      return row;
    });
    if (!cancelled) {
      throw new HttpError(409, MessageKey.TRANSPORT_TRIP_ALREADY_ENDED);
    }
    return this.toDetail(orgId, cancelled);
  }

  /**
   * Swaps the vehicle and/or crew of one open trip (breakdown, absence).
   * Only fields present in the body are touched, and a field sent with the
   * trip's current value is a no-op: it isn't re-checked, so a crew member
   * who has since gone INACTIVE doesn't block swapping the vehicle. Every
   * changed value must be the organisation's, at the trip's site or
   * site-less, and usable: an ACTIVE vehicle; an ACTIVE driver/attendant of
   * that kind.
   */
  async reassign(
    actor: Actor,
    id: string,
    body: ReassignTripBody,
  ): Promise<TripDetail> {
    const { orgId, trip } = await this.load(actor, id, "manage");
    const patch: Partial<Trip> = {};
    if (body.vehicleId !== undefined && body.vehicleId !== trip.vehicle_id) {
      if (body.vehicleId !== null) {
        const vehicle = await this.repos.vehicles.findById(
          orgId,
          body.vehicleId,
        );
        if (!vehicle) {
          throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
        }
        if (vehicle.site_id !== null && vehicle.site_id !== trip.site_id) {
          throw new HttpError(400, MessageKey.TRANSPORT_VEHICLE_WRONG_SITE);
        }
        if (vehicle.status !== "ACTIVE") {
          throw new HttpError(409, MessageKey.TRANSPORT_VEHICLE_UNAVAILABLE);
        }
      }
      patch.vehicle_id = body.vehicleId;
      if (trip.note === MessageKey.TRANSPORT_VEHICLE_UNAVAILABLE) {
        patch.note = null;
      }
    }
    for (const [field, column, kind] of [
      ["driverStaffId", "driver_staff_id", "DRIVER"],
      ["attendantStaffId", "attendant_staff_id", "ATTENDANT"],
    ] as const) {
      const staffId = body[field];
      if (staffId === undefined || staffId === trip[column]) continue;
      if (staffId !== null) {
        const staff = await this.repos.staff.findById(orgId, staffId);
        if (!staff) throw new HttpError(404, MessageKey.FLEET_STAFF_NOT_FOUND);
        if (staff.kind !== kind) {
          throw new HttpError(400, MessageKey.TRANSPORT_STAFF_WRONG_KIND, {
            field,
          });
        }
        if (
          staff.status !== "ACTIVE" ||
          (staff.site_id !== null && staff.site_id !== trip.site_id)
        ) {
          throw new HttpError(409, MessageKey.TRANSPORT_STAFF_UNAVAILABLE, {
            field,
          });
        }
      }
      patch[column] = staffId;
    }
    const updated = await this.repos.trips.transition(
      orgId,
      trip.id,
      OPEN_TRIP_STATUSES,
      patch,
    );
    if (!updated) {
      throw new HttpError(409, MessageKey.TRANSPORT_TRIP_ALREADY_ENDED);
    }
    return this.toDetail(orgId, updated);
  }
}
