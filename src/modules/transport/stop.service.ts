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
import { MessageKey } from "../../i18n/message-keys.js";
import {
  toStopView,
  type NamedRef,
  type Stop,
  type StopDetail,
  type StopView,
} from "./transport.model.js";
import type { TransportRepos } from "./transport.repos.js";
import type { CreateStopBody, UpdateStopBody } from "./transport.validation.js";

/** Postgres foreign_key_violation: something (a trip, a rider) still points at the row. */
function isForeignKeyViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23503";
}

/** Pick-up/drop points. Every stop belongs to a site; scope is checked on it. */
export class StopsService {
  constructor(private readonly repos: TransportRepos) {}

  private async load(
    actor: Actor,
    id: string,
    permission: TenantPermission,
  ): Promise<{ orgId: string; stop: Stop }> {
    const orgId = getActorOrgId(actor);
    const stop = await this.repos.stops.findById(orgId, id);
    if (!stop) throw new HttpError(404, MessageKey.TRANSPORT_STOP_NOT_FOUND);
    assertSiteAccess(actor, permission, stop.site_id);
    return { orgId, stop };
  }

  private async views(orgId: string, stops: Stop[]): Promise<StopView[]> {
    const siteIds = [...new Set(stops.map((s) => s.site_id))];
    const [sites, counts] = await Promise.all([
      this.repos.sites.findByIds(orgId, siteIds),
      this.repos.stops.routeCounts(
        orgId,
        stops.map((s) => s.id),
      ),
    ]);
    const siteOf = new Map<string, NamedRef>(
      sites.map((s) => [s.id, { id: s.id, name: s.name }]),
    );
    return stops.map((stop) =>
      toStopView(
        stop,
        siteOf.get(stop.site_id) ?? { id: stop.site_id, name: "" },
        counts.get(stop.id) ?? 0,
      ),
    );
  }

  private async toDetail(orgId: string, stop: Stop): Promise<StopDetail> {
    const [[view], routes] = await Promise.all([
      this.views(orgId, [stop]),
      this.repos.stops.routesFor(orgId, stop.id),
    ]);
    return { ...view, routes };
  }

  async list(actor: Actor, query: ListQuery): Promise<ListResult<StopView>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.stops.paginateStops(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      siteIds: query.filters.siteId,
      visibleSiteIds: siteFilter(actor, "stop.view"),
    });
    return toListResult(
      await this.views(orgId, data),
      total,
      query.page,
      query.pageSize,
    );
  }

  async detail(actor: Actor, id: string): Promise<StopDetail> {
    const { orgId, stop } = await this.load(actor, id, "stop.view");
    return this.toDetail(orgId, stop);
  }

  async create(actor: Actor, body: CreateStopBody): Promise<StopDetail> {
    const orgId = getActorOrgId(actor);
    assertSiteAccess(actor, "stop.manage", body.siteId);
    if (!(await this.repos.sites.findById(orgId, body.siteId))) {
      throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    }
    const stop = await this.repos.stops.insert(orgId, {
      site_id: body.siteId,
      name: body.name,
      landmark: body.landmark ?? null,
      latitude: body.latitude,
      longitude: body.longitude,
      radius_meters: body.radiusMeters,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return this.toDetail(orgId, stop);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateStopBody,
  ): Promise<StopDetail> {
    const { orgId, stop } = await this.load(actor, id, "stop.manage");
    const updated = await this.repos.stops.update(orgId, stop.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.landmark !== undefined ? { landmark: body.landmark } : {}),
      ...(body.latitude !== undefined ? { latitude: body.latitude } : {}),
      ...(body.longitude !== undefined ? { longitude: body.longitude } : {}),
      ...(body.radiusMeters !== undefined
        ? { radius_meters: body.radiusMeters }
        : {}),
      updated_at: new Date(),
    });
    if (!updated) throw new HttpError(404, MessageKey.TRANSPORT_STOP_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /** Refused while the stop is on a route or referenced by trips or riders. */
  async remove(actor: Actor, id: string): Promise<void> {
    const { orgId, stop } = await this.load(actor, id, "stop.manage");
    const routes = (await this.repos.stops.routeCounts(orgId, [stop.id])).get(
      stop.id,
    );
    if (routes) {
      throw new HttpError(409, MessageKey.TRANSPORT_STOP_IN_USE, { routes });
    }
    try {
      await this.repos.stops.delete(orgId, stop.id);
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new HttpError(409, MessageKey.TRANSPORT_STOP_IN_USE, {
          routes: 0,
        });
      }
      throw error;
    }
  }
}
