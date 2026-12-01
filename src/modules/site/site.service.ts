import {
  assertSiteAccess,
  getActorOrgId,
  grantFor,
  isTenantPermission,
  siteFilter,
  type Actor,
  type EntitlementsProvider,
} from "../../core/authorization/index.js";
import {
  HttpError,
  toListResult,
  type ListQuery,
  type ListResult,
} from "../../core/http/index.js";
import type { RateLimiter } from "../../core/rate-limit/index.js";
import {
  isUniqueViolation,
  type TransactionRunner,
} from "../../core/repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import {
  GeocoderUnavailableError,
  type GeocodeHit,
  type Geocoder,
} from "./geocoding/index.js";
import {
  applySiteSettingsPatch,
  effectiveSettings,
  orgDefaults,
} from "./settings.js";
import {
  toHolidayView,
  toSiteListItem,
  type HolidayView,
  type Site,
  type SiteContacts,
  type SiteDetail,
  type SiteListItem,
  type SiteOption,
} from "./site.model.js";
import type { SiteRepos } from "./site.repos.js";
import type {
  CreateHolidayBody,
  CreateSiteBody,
  UpdateSiteBody,
} from "./site.validation.js";

/** Address searches allowed per user per minute (on top of the geocoder's own pacing). */
export const GEOCODE_LIMIT = { limit: 30, windowSeconds: 60 };
const MIN_GEOCODE_QUERY = 3;

function contactsFrom(
  input: CreateSiteBody["contacts"] | null | undefined,
): SiteContacts | null {
  if (!input) return null;
  const contacts: SiteContacts = {
    name: input.name ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
  };
  return contacts.name || contacts.email || contacts.phone ? contacts : null;
}

/**
 * Sites (schools, depots, campuses) and their holidays. Every read is
 * limited to the actor's organisation by the repositories, and to the sites
 * where the actor holds the route's permission (site scope): a SITE-scoped
 * admin sees and edits only their own sites; creating and deleting sites
 * needs the permission org-wide.
 */
export class SitesService {
  constructor(
    private readonly repos: SiteRepos,
    private readonly transaction: TransactionRunner<SiteRepos>,
    private readonly entitlements: EntitlementsProvider,
    private readonly geocoder: Geocoder,
    private readonly limiter: RateLimiter,
  ) {}

  private async load(
    actor: Actor,
    id: string,
    permission: "site.view" | "site.manage",
  ): Promise<{ orgId: string; site: Site }> {
    const orgId = getActorOrgId(actor);
    const site = await this.repos.sites.findById(orgId, id);
    if (!site) throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    assertSiteAccess(actor, permission, site.id);
    return { orgId, site };
  }

  private assertOrgWide(actor: Actor): void {
    if (grantFor(actor, "site.manage").scope !== "ORG") {
      throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
    }
  }

  private async toDetail(orgId: string, site: Site): Promise<SiteDetail> {
    const [usage, org] = await Promise.all([
      this.repos.sites.usage(orgId, [site.id]),
      this.repos.organization.get(orgId),
    ]);
    return {
      ...toSiteListItem(site, usage.get(site.id) ?? { vehicles: 0, staff: 0 }),
      contacts: site.contacts,
      settings: site.settings ?? {},
      effectiveSettings: effectiveSettings(
        orgDefaults(org?.default_settings),
        site.settings,
      ),
      updatedAt: site.updated_at.toISOString(),
    };
  }

  async list(
    actor: Actor,
    query: ListQuery,
  ): Promise<ListResult<SiteListItem>> {
    const orgId = getActorOrgId(actor);
    const { data, total } = await this.repos.sites.paginateSites(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      statuses: query.filters.status,
      visibleSiteIds: siteFilter(actor, "site.view"),
    });
    const usage = await this.repos.sites.usage(
      orgId,
      data.map((s) => s.id),
    );
    return toListResult(
      data.map((site) =>
        toSiteListItem(site, usage.get(site.id) ?? { vehicles: 0, staff: 0 }),
      ),
      total,
      query.page,
      query.pageSize,
    );
  }

  /**
   * The sites where the actor holds `permission` — for pickers (role
   * assignment, a vehicle's or a staff member's site). 403 when the actor
   * doesn't hold it at all.
   */
  async options(actor: Actor, permission: string): Promise<SiteOption[]> {
    if (!isTenantPermission(permission)) {
      throw new HttpError(400, MessageKey.SITE_INVALID_REQUEST);
    }
    const orgId = getActorOrgId(actor);
    const rows = await this.repos.sites.listOptions(
      orgId,
      siteFilter(actor, permission),
    );
    return rows.map(({ id, name, code, status }) => ({
      id,
      name,
      code,
      status,
    }));
  }

  async detail(actor: Actor, id: string): Promise<SiteDetail> {
    const { orgId, site } = await this.load(actor, id, "site.view");
    return this.toDetail(orgId, site);
  }

  async create(actor: Actor, body: CreateSiteBody): Promise<SiteDetail> {
    const orgId = getActorOrgId(actor);
    this.assertOrgWide(actor);
    const site = await this.transaction(async (repos) => {
      // One creator at a time per organisation, so two requests can't both
      // take the last site the plan allows.
      await repos.organization.lock(orgId);
      const { limits } = await this.entitlements.forOrg(orgId);
      if (limits.sites !== null) {
        const used = await repos.sites.countLive(orgId);
        if (used >= limits.sites) {
          throw new HttpError(409, MessageKey.SITE_PLAN_LIMIT, {
            limit: limits.sites,
          });
        }
      }
      if (await repos.sites.findByCode(orgId, body.code)) {
        throw new HttpError(409, MessageKey.SITE_CODE_TAKEN);
      }
      try {
        return await repos.sites.insert(orgId, {
          name: body.name,
          code: body.code,
          status: "ACTIVE",
          board: body.board ?? null,
          address: body.address,
          latitude: body.latitude ?? null,
          longitude: body.longitude ?? null,
          timezone: body.timezone,
          contacts: contactsFrom(body.contacts),
          settings: applySiteSettingsPatch(null, body.settings ?? {}),
          deleted_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        });
      } catch (error) {
        if (isUniqueViolation(error, "sites_org_code_uidx")) {
          throw new HttpError(409, MessageKey.SITE_CODE_TAKEN);
        }
        throw error;
      }
    });
    return this.toDetail(orgId, site);
  }

  async update(
    actor: Actor,
    id: string,
    body: UpdateSiteBody,
  ): Promise<SiteDetail> {
    const { orgId, site } = await this.load(actor, id, "site.manage");
    const updated = await this.repos.sites.update(orgId, site.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.board !== undefined ? { board: body.board } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
      ...(body.latitude !== undefined
        ? { latitude: body.latitude, longitude: body.longitude ?? null }
        : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.contacts !== undefined
        ? { contacts: contactsFrom(body.contacts) }
        : {}),
      ...(body.settings !== undefined
        ? { settings: applySiteSettingsPatch(site.settings, body.settings) }
        : {}),
      updated_at: new Date(),
    });
    if (!updated) throw new HttpError(404, MessageKey.SITE_NOT_FOUND);
    return this.toDetail(orgId, updated);
  }

  /**
   * Soft delete, org-wide admins only, and only once nothing lives at the
   * site any more: vehicles, active staff, users' role assignments, routes
   * and passengers who haven't left must be moved or removed first (409
   * site.inUse with the counts).
   */
  async remove(actor: Actor, id: string): Promise<void> {
    this.assertOrgWide(actor);
    const { orgId, site } = await this.load(actor, id, "site.manage");
    const usage = (await this.repos.sites.usage(orgId, [site.id])).get(site.id);
    if (usage && Object.values(usage).some((count) => count > 0)) {
      throw new HttpError(409, MessageKey.SITE_IN_USE, { ...usage });
    }
    await this.repos.sites.softDelete(orgId, site.id);
  }

  async holidays(actor: Actor, id: string): Promise<HolidayView[]> {
    const { orgId, site } = await this.load(actor, id, "site.view");
    return (await this.repos.holidays.listForSite(orgId, site.id)).map(
      toHolidayView,
    );
  }

  async addHoliday(
    actor: Actor,
    id: string,
    body: CreateHolidayBody,
  ): Promise<HolidayView> {
    const { orgId, site } = await this.load(actor, id, "site.manage");
    const created = await this.repos.holidays.insertIfFree(orgId, {
      site_id: site.id,
      date: body.date,
      name: body.name ?? "",
      suspends_transport: body.suspendsTransport ?? true,
    });
    if (!created) {
      throw new HttpError(409, MessageKey.SITE_HOLIDAY_DATE_TAKEN);
    }
    return toHolidayView(created);
  }

  async removeHoliday(
    actor: Actor,
    id: string,
    holidayId: string,
  ): Promise<void> {
    const { orgId, site } = await this.load(actor, id, "site.manage");
    if (!(await this.repos.holidays.deleteForSite(orgId, site.id, holidayId))) {
      throw new HttpError(404, MessageKey.SITE_HOLIDAY_NOT_FOUND);
    }
  }

  /** Address search for a map pin; throttled per user, 503 when the geocoder can't answer. */
  async geocode(actor: Actor, query: string): Promise<GeocodeHit[]> {
    const q = query.trim().slice(0, 200);
    if (q.length < MIN_GEOCODE_QUERY) return [];
    const hit = await this.limiter.hit(
      `geocode:${actor.userId}`,
      GEOCODE_LIMIT,
    );
    if (!hit.allowed) {
      throw new HttpError(429, MessageKey.HTTP_TOO_MANY_REQUESTS, {
        retryAfterSeconds: hit.retryAfterSeconds,
      });
    }
    try {
      return await this.geocoder.search(q);
    } catch (error) {
      if (error instanceof GeocoderUnavailableError) {
        throw new HttpError(503, MessageKey.SITE_GEOCODER_UNAVAILABLE);
      }
      throw error;
    }
  }
}
