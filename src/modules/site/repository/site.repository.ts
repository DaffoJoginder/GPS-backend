import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Site, SiteUsage } from "../site.model.js";

/**
 * Sites of one organisation. Soft-deleted sites are invisible to every
 * method here (the scoped base query excludes them), so a deleted site can't
 * be read, edited or picked by another module.
 */
export class SitesRepository extends TenantRepository<Site> {
  constructor(db: Knex) {
    super(db, Tables.SITES);
  }

  protected override scoped(orgId: string): Knex.QueryBuilder {
    return super.scoped(orgId).whereNull(`${this.table}.deleted_at`);
  }

  async findByCode(orgId: string, code: string): Promise<Site | undefined> {
    return (await this.scoped(orgId)
      .whereRaw("lower(code) = lower(?)", [code])
      .first()) as Site | undefined;
  }

  async paginateSites(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      statuses?: string[];
      /** Null: every site of the organisation. */
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<Site>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "code", "address"],
      filters: { status: query.statuses },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("id", query.visibleSiteIds);
      },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }

  /** Every site of the organisation (or only `ids`), sorted by name. */
  async listOptions(orgId: string, ids: string[] | null): Promise<Site[]> {
    const query = this.scoped(orgId).orderByRaw("lower(name) asc");
    if (ids) query.whereIn("id", ids);
    return (await query) as Site[];
  }

  /** Live vehicles, staff, role assignments, routes and passengers per site. */
  async usage(
    orgId: string,
    siteIds: string[],
  ): Promise<Map<string, SiteUsage>> {
    const map = new Map<string, SiteUsage>(
      siteIds.map((id) => [
        id,
        { vehicles: 0, staff: 0, users: 0, routes: 0, passengers: 0 },
      ]),
    );
    if (siteIds.length === 0) return map;
    const s = this.table;
    const rows = (await this.scoped(orgId)
      .whereIn(`${s}.id`, siteIds)
      .select(
        `${s}.id`,
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.VEHICLES} v WHERE v.organization_id = ${s}.organization_id
            AND v.site_id = ${s}.id AND v.deleted_at IS NULL)::int AS vehicles`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.STAFF_PROFILES} p WHERE p.organization_id = ${s}.organization_id
            AND p.site_id = ${s}.id AND p.status = 'ACTIVE')::int AS staff`,
        ),
        this.db.raw(
          `(SELECT count(DISTINCT ur.user_id) FROM ${Tables.USER_ROLE_SITES} urs
            JOIN ${Tables.USER_ROLES} ur ON ur.id = urs.user_role_id
            WHERE urs.site_id = ${s}.id)::int AS users`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.ROUTES} r WHERE r.organization_id = ${s}.organization_id
            AND r.site_id = ${s}.id)::int AS routes`,
        ),
        this.db.raw(
          `(SELECT count(*) FROM ${Tables.PASSENGERS} p WHERE p.organization_id = ${s}.organization_id
            AND p.site_id = ${s}.id AND p.status <> 'LEFT')::int AS passengers`,
        ),
      )) as ({ id: string } & SiteUsage)[];
    for (const { id, ...usage } of rows) map.set(id, usage);
    return map;
  }

  /** Sites counted against the plan limit (every site not deleted). */
  async countLive(orgId: string): Promise<number> {
    return this.count(orgId);
  }

  async softDelete(orgId: string, id: string): Promise<boolean> {
    const changed = (await this.scoped(orgId).where({ id }).update({
      deleted_at: this.db.fn.now(),
      status: "INACTIVE",
      updated_at: this.db.fn.now(),
    })) as number;
    return changed > 0;
  }
}
