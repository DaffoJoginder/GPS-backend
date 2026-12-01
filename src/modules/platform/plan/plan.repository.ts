import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  BaseRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { Plan } from "./plan.model.js";

export class PlansRepository extends BaseRepository<Plan> {
  constructor(db: Knex) {
    super(db, Tables.PLANS);
  }

  async findByName(name: string): Promise<Plan | undefined> {
    return (await this.query()
      .whereRaw("lower(name) = lower(?)", [name])
      .first()) as Plan | undefined;
  }

  async paginatePlans(query: {
    page: number;
    pageSize: number;
    search?: string;
    industries?: string[];
    active?: boolean;
  }): Promise<PaginateResult<Plan>> {
    return this.paginate({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      searchColumns: ["name"],
      filters: { industry: query.industries },
      scope: (q) => {
        if (query.active !== undefined) q.where("is_active", query.active);
      },
      orderBy: [
        { column: "name", direction: "asc", ignoreCase: true },
        { column: "id", direction: "asc" },
      ],
    });
  }
}
