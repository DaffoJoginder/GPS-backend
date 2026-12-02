import {
  assertSiteAccess,
  getActorOrgId,
  siteFilter,
  type Actor,
  type TenantPermission,
} from "../../core/authorization/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import {
  isUniqueViolation,
  type TransactionRunner,
} from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { todayInZone, toMinutes } from "./clock.js";
import type { RouteStopSummary } from "./repository/index.js";
import type {
  SiteRef,
  Route,
  RouteDetail,
  RouteListItem,
} from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";
import type {
  CreateRouteBody,
  ReplaceRouteStopsBody,
  UpdateRouteBody,
} from "./transport.validation.js";

interface Window {
  days: number[];
  start: string;
  end: string;
}

function overlaps(a: Window, b: Window): boolean {
  return (
    a.days.some((d) => b.days.includes(d)) &&
    toMinutes(a.start) < toMinutes(b.end) &&
    toMinutes(b.start) < toMinutes(a.end)
  );
}

/**
 * Routes and their ordered stops. Every route belongs to a site and scope is
 * checked on it; the stop list is replaced atomically under a row lock.
 */
export class RoutesService {
  constructor(
    private readonly repos: TransportRepos,
    private readonly transaction: TransactionRunner<TransportRepos>,
  ) {}

  private async load(
    actor: Actor,
    id: string,
    permission: TenantPermission,
  ): Promise<{ orgId: string; route: Route }> {
    const orgId = getActorOrgId(actor);
    const route = await this.repos.routes.findById(orgId, id);
    if (!route) throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
    assertSiteAccess(actor, permission, route.site_id);
    return { orgId, route };
  }

  private async items(
    orgId: string,
    routes: Route[],
  ): Promise<RouteListItem[]> {
    const siteIds = [...new Set(routes.map((r) => r.site_id))];
    const vehicleIds = [
      ...new Set(routes.flatMap((r) => r.default_vehicle_id ?? [])),
    ];
    const [sites, vehicles, summaries] = await Promise.all([
      this.repos.sites.findByIds(orgId, siteIds),
      this.repos.vehicles.findByIds(orgId, vehicleIds),
      this.repos.routes.stopSummaries(
        orgId,
        routes.map((r) => r.id),
      ),
    ]);
    const siteOf = new Map<string, SiteRef>(
      sites.map((s) => [
        s.id,
        { id: s.id, name: s.name, timezone: s.timezone },
      ]),
    );
    const vehicleOf = new Map(vehicles.map((v) => [v.id, v]));
    return routes.map((route) => {
      const vehicle = route.default_vehicle_id
        ? vehicleOf.get(route.default_vehicle_id)
        : undefined;
      const summary = summaries.get(route.id);
      return {
        id: route.id,
        site: siteOf.get(route.site_id) ?? {
          id: route.site_id,
          name: "",
          timezone: "",
        },
        code: route.code,
        name: route.name,
        shift: route.shift,
        direction: route.direction,
        daysOfWeek: route.days_of_week,
        active: route.active,
        defaultVehicle: vehicle
          ? { id: vehicle.id, registrationNumber: vehicle.registration_number }
          : null,
        stopCount: summary?.count ?? 0,
        startTime: summary?.start ?? null,
        endTime: summary?.end ?? null,
        createdAt: route.created_at.toISOString(),
      };
    });
  }

  /** Today in the organisation's zone: riders "currently" on a stop, counted the way trips count days. */
  private async orgToday(orgId: string): Promise<string> {
    const org = await this.repos.orgs.findById(orgId);
    return todayInZone(org?.timezone);
  }

  private async toDetail(orgId: string, route: Route): Promise<RouteDetail> {
    const today = await this.orgToday(orgId);
    const [[item], stops, assigned] = await Promise.all([
      this.items(orgId, [route]),
      this.repos.routeStops.forRoutes(orgId, [route.id]),
      this.repos.routeStops.assignedCounts(orgId, route.id, today),
    ]);
    return {
      ...item,
      updatedAt: route.updated_at.toISOString(),
      stops: stops.map((s) => ({
        stopId: s.stop_id,
        sequence: s.sequence,
        scheduledTime: s.scheduled_time,
        name: s.name,
        landmark: s.landmark,
        latitude: s.latitude,
        longitude: s.longitude,
        radiusMeters: s.radius_meters,
        assignedPassengers: assigned.get(s.stop_id) ?? 0,
      })),
    };
  }

  /** The default vehicle must be the organisation's, at the route's site or site-less. */
  private async assertVehicleFits(
    orgId: string,
    siteId: string,
    vehicleId: string | null | undefined,
  ): Promise<void> {
    if (!vehicleId) return;
    const vehicle = await this.repos.vehicles.findById(orgId, vehicleId);
    if (!vehicle) throw new HttpError(404, MessageKey.FLEET_VEHICLE_NOT_FOUND);
    if (vehicle.site_id !== null && vehicle.site_id !== siteId) {
      throw new HttpError(400, MessageKey.TRANSPORT_VEHICLE_WRONG_SITE);
    }
  }

  /**
   * A vehicle can't be the default of two active routes whose time windows
   * overlap on a shared weekday (the old TRN rule).
   */
  private async assertNoWindowOverlap(
    repos: TransportRepos,
    orgId: string,
    route: Pick<Route, "id" | "default_vehicle_id" | "days_of_week" | "active">,
    window: RouteStopSummary,
  ): Promise<void> {
    if (!route.default_vehicle_id || !route.active || window.count < 2) return;
    const others = await repos.routes.activeOnVehicle(
      orgId,
      route.default_vehicle_id,
      route.id,
    );
    if (others.length === 0) return;
    const summaries = await repos.routes.stopSummaries(
      orgId,
      others.map((r) => r.id),
    );
    const mine: Window = {
      days: route.days_of_week,
      start: window.start!,
      end: window.end!,
    };
    for (const other of others) {
      const s = summaries.get(other.id);
      if (!s || s.count < 2) continue;
      if (
        overlaps(mine, {
          days: other.days_of_week,
          start: s.start!,
          end: s.end!,
        })
      ) {
        throw new HttpError(409, MessageKey.TRANSPORT_VEHICLE_WINDOW_OVERLAP, {
          routeId: other.id,
          code: other.code,
        });
      }
    }
  }

  async list(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<RouteListItem>> {
    const orgId = getActorOrgId(actor);
    const active = query.filters.active?.[0];
    const { data, total } = await this.repos.routes.paginateRoutes(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      siteIds: query.filters.siteId,
      shifts: query.filters.shift,
      directions: query.filters.direction,
      active: active === "true" ? true : active === "false" ? false : undefined,
      visibleSiteIds: siteFilter(actor, "route.view"),
    });
    return toListResult(
      await this.items(orgId, data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<RouteDetail> {
    const { orgId, route } = await this.load(actor, id, "route.view");
    return this.toDetail(orgId, route);
  }

  async create(actor: Actor, body: CreateRouteBody): Promise<RouteDetail> {
    const orgId = getActorOrgId(actor);
    assertSiteAccess(actor, "route.manage", body.siteId);
    if (!(await this.repos.sites.findById(orgId, body.siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
    await this.assertVehicleFits(orgId, body.siteId, body.defaultVehicleId);
    if (await this.repos.routes.findByCode(orgId, body.siteId, body.code)) {
      throw new HttpError(409, MessageKey.TRANSPORT_ROUTE_CODE_TAKEN);
    }
    let route: Route;
    try {
      route = await this.repos.routes.insert(orgId, {
        site_id: body.siteId,
        code: body.code,
        name: body.name,
        shift: body.shift,
        direction: body.direction,
        days_of_week: body.daysOfWeek,
        default_vehicle_id: body.defaultVehicleId ?? null,
        active: body.active ?? true,
        created_at: new Date(),
        updated_at: new Date(),
      });
    } catch (error) {
      if (isUniqueViolation(error, "routes_site_id_code_unique")) {
        throw new HttpError(409, MessageKey.TRANSPORT_ROUTE_CODE_TAKEN);
      }
      throw error;
    }
    return this.toDetail(orgId, route);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateRouteBody,
  ): Promise<RouteDetail> {
    const { orgId, route } = await this.load(actor, id, "route.manage");
    if (body.defaultVehicleId !== undefined) {
      await this.assertVehicleFits(orgId, route.site_id, body.defaultVehicleId);
    }
    const updated = await this.transaction(async (repos) => {
      const locked = await repos.routes.lockById(orgId, route.id);
      if (!locked) {
        throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
      }
      const next = {
        id: locked.id,
        default_vehicle_id:
          body.defaultVehicleId !== undefined
            ? body.defaultVehicleId
            : locked.default_vehicle_id,
        days_of_week: body.daysOfWeek ?? locked.days_of_week,
        active: body.active ?? locked.active,
      };
      const summary = (
        await repos.routes.stopSummaries(orgId, [locked.id])
      ).get(locked.id)!;
      await this.assertNoWindowOverlap(repos, orgId, next, summary);
      return repos.routes.update(orgId, locked.id, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.shift !== undefined ? { shift: body.shift } : {}),
        ...(body.direction !== undefined ? { direction: body.direction } : {}),
        days_of_week: next.days_of_week,
        default_vehicle_id: next.default_vehicle_id,
        active: next.active,
        updated_at: new Date(),
      });
    });
    if (!updated)
      throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /**
   * Deletes a route with no history (its scheduled/cancelled trips go with
   * it). A route that has run or has riders is deactivated instead.
   */
  async remove(actor: Actor, id: string): Promise<void> {
    const { orgId, route } = await this.load(actor, id, "route.manage");
    await this.transaction(async (repos) => {
      if (!(await repos.routes.lockById(orgId, route.id))) {
        throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
      }
      if (await repos.routes.hasHistory(orgId, route.id)) {
        throw new HttpError(409, MessageKey.TRANSPORT_ROUTE_IN_USE);
      }
      await repos.routes.delete(orgId, route.id);
    });
  }

  /**
   * Replaces the ordered stop list in one transaction with the route row
   * locked, so concurrent edits can't interleave. Errors about one entry
   * carry its `index` and `stopId` so the editor can point at the row.
   */
  async replaceStops(
    actor: Actor,
    id: string,
    body: ReplaceRouteStopsBody,
  ): Promise<RouteDetail> {
    const { orgId, route } = await this.load(actor, id, "route.manage");
    const entries = body.stops;
    if (entries.length < 2) {
      throw new HttpError(400, MessageKey.TRANSPORT_ROUTE_NEEDS_TWO_STOPS);
    }
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (seen.has(entry.stopId)) {
        throw new HttpError(400, MessageKey.TRANSPORT_ROUTE_STOP_DUPLICATE, {
          index,
          stopId: entry.stopId,
        });
      }
      seen.add(entry.stopId);
      if (
        index > 0 &&
        toMinutes(entry.scheduledTime) <=
          toMinutes(entries[index - 1].scheduledTime)
      ) {
        throw new HttpError(
          400,
          MessageKey.TRANSPORT_ROUTE_STOP_TIMES_NOT_INCREASING,
          { index, stopId: entry.stopId },
        );
      }
    });
    const stops = await this.repos.stops.findByIds(orgId, [...seen]);
    const stopOf = new Map(stops.map((s) => [s.id, s]));
    entries.forEach((entry, index) => {
      const stop = stopOf.get(entry.stopId);
      if (!stop) {
        throw new HttpError(404, MessageKey.TRANSPORT_STOP_NOT_FOUND, {
          index,
          stopId: entry.stopId,
        });
      }
      if (stop.site_id !== route.site_id) {
        throw new HttpError(400, MessageKey.TRANSPORT_STOP_WRONG_SITE, {
          index,
          stopId: entry.stopId,
        });
      }
    });

    const today = await this.orgToday(orgId);
    const updated = await this.transaction(async (repos) => {
      const locked = await repos.routes.lockById(orgId, route.id);
      if (!locked) {
        throw new HttpError(404, MessageKey.TRANSPORT_ROUTE_NOT_FOUND);
      }
      // Riders still assigned to a stop keep it on the route.
      const assigned = await repos.routeStops.assignedCounts(
        orgId,
        locked.id,
        today,
      );
      for (const [stopId, count] of assigned) {
        if (count > 0 && !seen.has(stopId)) {
          throw new HttpError(409, MessageKey.TRANSPORT_ROUTE_STOP_ASSIGNED, {
            stopId,
            passengers: count,
          });
        }
      }
      await this.assertNoWindowOverlap(repos, orgId, locked, {
        count: entries.length,
        start: entries[0].scheduledTime,
        end: entries[entries.length - 1].scheduledTime,
      });
      await repos.routeStops.replaceForRoute(
        orgId,
        locked.id,
        entries.map((entry, index) => ({
          stop_id: entry.stopId,
          sequence: index + 1,
          scheduled_time: entry.scheduledTime,
        })),
      );
      return repos.routes.update(orgId, locked.id, { updated_at: new Date() });
    });
    return this.toDetail(orgId, updated!);
  }
}
