import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Passenger } from "../passenger.model.js";

export class PassengersRepository extends TenantRepository<Passenger> {
  constructor(db: Knex) {
    super(db, Tables.PASSENGERS);
  }

  async paginatePassengers(
    orgId: string,
    query: {
      page: number;
      pageSize: number;
      search?: string;
      siteIds?: string[];
      statuses?: string[];
      grades?: string[];
      routeIds?: string[];
      today: string;
      /** Null: every site. */
      visibleSiteIds: string[] | null;
    },
  ): Promise<PaginateResult<Passenger>> {
    const t = this.table;
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["first_name", "last_name", "external_id"],
      filters: { site_id: query.siteIds, status: query.statuses },
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
        if (query.grades?.length) {
          q.whereRaw("profile->>'grade' = ANY(?)", [query.grades]);
        }
        if (query.routeIds?.length) {
          const routeIds = query.routeIds;
          q.whereExists((sub) =>
            sub
              .select(this.db.raw("1"))
              .from(`${Tables.PASSENGER_TRANSPORT} as pt`)
              .whereRaw(`pt.passenger_id = ${t}.id`)
              .where((w) =>
                w
                  .whereNull("pt.valid_to")
                  .orWhere("pt.valid_to", ">=", query.today),
              )
              .where((w) =>
                w
                  .whereIn("pt.pickup_route_id", routeIds)
                  .orWhereIn("pt.drop_route_id", routeIds),
              ),
          );
        }
      },
      orderBy: [
        { column: "first_name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }

  async findByExternalId(
    orgId: string,
    siteId: string,
    externalId: string,
  ): Promise<Passenger | undefined> {
    return (await this.scoped(orgId)
      .where({ site_id: siteId })
      .whereRaw("lower(external_id) = lower(?)", [externalId])
      .first()) as Passenger | undefined;
  }

  /** Passengers counted against the plan limit: everyone who hasn't left. */
  async countCounted(orgId: string): Promise<number> {
    const [row] = (await this.scoped(orgId)
      .whereNot("status", "LEFT")
      .count({ count: "*" })) as { count: string }[];
    return Number(row?.count ?? 0);
  }

  /** Row-locks the organisation so creates checking the plan limit run one at a time. */
  async lockOrganization(orgId: string): Promise<void> {
    await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .forUpdate()
      .first("id");
  }

  async lockById(orgId: string, id: string): Promise<Passenger | undefined> {
    return (await this.scoped(orgId).where({ id }).forUpdate().first()) as
      Passenger | undefined;
  }

  /** The passengers (not LEFT) a user is a guardian of. */
  async ofGuardian(
    orgId: string,
    userId: string,
  ): Promise<(Passenger & { relation: string })[]> {
    const t = this.table;
    const g = Tables.PASSENGER_GUARDIANS;
    return (await this.scoped(orgId)
      .join(g, `${g}.passenger_id`, `${t}.id`)
      .where(`${g}.user_id`, userId)
      .whereNot(`${t}.status`, "LEFT")
      .orderByRaw(`lower(${t}.first_name) asc`)
      .select(`${t}.*`, `${g}.relation`)) as (Passenger & {
      relation: string;
    })[];
  }
}
