import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { PaginateResult } from "../../../core/repository/index.js";
import { UsersRepository, type User } from "../../auth/index.js";

export interface DirectoryQuery {
  page: number;
  pageSize: number;
  search?: string;
  statuses?: string[];
  roleIds?: string[];
  siteIds?: string[];
  /** Only users with one of these personas. */
  personas?: string[];
  /** Never users with one of these personas (e.g. `rider` hides parents). */
  excludePersonas?: string[];
  /**
   * Null: every user of the organisation. Otherwise the actor's sites: only
   * users with no ORG-scoped assignment and at least one assignment at one of
   * these sites are returned — a site admin never sees an org-wide account.
   */
  visibleSites: string[] | null;
}

/** The users screen's queries over `users`, joined to role assignments. */
export class DirectoryRepository extends UsersRepository {
  constructor(db: Knex) {
    super(db);
  }

  private assignmentExists(
    q: Knex.QueryBuilder,
    build: (sub: Knex.QueryBuilder) => void,
  ): Knex.QueryBuilder {
    return q.whereExists((sub) => {
      sub
        .select(this.db.raw("1"))
        .from(`${Tables.USER_ROLES} as ur`)
        .whereRaw(`ur.user_id = ${Tables.USERS}.id`);
      build(sub);
    });
  }

  /**
   * Row-locks the organisation until the transaction ends, so concurrent
   * seat checks and last-Org-Admin checks run one at a time.
   */
  async lockOrganization(orgId: string): Promise<void> {
    if (!orgId) throw new Error("organizations: an orgId is required");
    await this.db(Tables.ORGANIZATIONS)
      .where({ id: orgId })
      .forUpdate()
      .first("id");
  }

  /** Staff seats in use against the plan's user limit: invited or active, parents excluded. */
  async countSeats(orgId: string): Promise<number> {
    const [row] = (await this.scoped(orgId)
      .whereIn("status", ["INVITED", "ACTIVE"])
      .whereNot("persona", "rider")
      .count({ count: "*" })) as { count: string }[];
    return Number(row?.count ?? 0);
  }

  async paginateDirectory(
    orgId: string,
    query: DirectoryQuery,
  ): Promise<PaginateResult<User>> {
    const { visibleSites, roleIds, siteIds, excludePersonas } = query;
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name", "email", "phone"],
      filters: { status: query.statuses, persona: query.personas },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
      scope: (q) => {
        if (visibleSites !== null) {
          if (visibleSites.length === 0) {
            q.whereRaw("false");
            return;
          }
          q.whereNotExists((sub) => {
            sub
              .select(this.db.raw("1"))
              .from(`${Tables.USER_ROLES} as ur`)
              .whereRaw(`ur.user_id = ${Tables.USERS}.id`)
              .where("ur.scope", "ORG");
          });
          this.assignmentExists(q, (sub) =>
            sub
              .join(
                `${Tables.USER_ROLE_SITES} as urs`,
                "urs.user_role_id",
                "ur.id",
              )
              .whereIn("urs.site_id", visibleSites),
          );
        }
        if (excludePersonas?.length) {
          q.whereNotIn(`${Tables.USERS}.persona`, excludePersonas);
        }
        if (roleIds?.length) {
          this.assignmentExists(q, (sub) => sub.whereIn("ur.role_id", roleIds));
        }
        if (siteIds?.length) {
          // An ORG-scoped user works at every site, so they match any site filter.
          q.where((w) => {
            this.assignmentExists(w, (sub) => sub.where("ur.scope", "ORG"));
            w.orWhereExists((sub) =>
              sub
                .select(this.db.raw("1"))
                .from(`${Tables.USER_ROLES} as ur`)
                .join(
                  `${Tables.USER_ROLE_SITES} as urs`,
                  "urs.user_role_id",
                  "ur.id",
                )
                .whereRaw(`ur.user_id = ${Tables.USERS}.id`)
                .whereIn("urs.site_id", siteIds),
            );
          });
        }
      },
    });
  }
}
