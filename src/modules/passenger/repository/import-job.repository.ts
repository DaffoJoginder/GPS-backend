import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import {
  TenantRepository,
  type PaginateResult,
} from "../../../core/repository/index.js";
import type { ImportJob } from "../passenger.model.js";

export class ImportJobsRepository extends TenantRepository<ImportJob> {
  constructor(db: Knex) {
    super(db, Tables.IMPORT_JOBS);
  }

  async create(
    orgId: string,
    row: Pick<
      ImportJob,
      "site_id" | "file_name" | "file_sha256" | "total_rows" | "created_by"
    >,
  ): Promise<ImportJob> {
    const [created] = (await this.db(this.table)
      .insert({ ...row, organization_id: orgId, kind: "PASSENGERS" })
      .returning("*")) as ImportJob[];
    return created;
  }

  /** Writes progress or the final result; `errors` is stored as jsonb. */
  async save(
    orgId: string,
    id: string,
    patch: Partial<
      Pick<
        ImportJob,
        | "status"
        | "created_count"
        | "updated_count"
        | "failed_count"
        | "errors"
        | "completed_at"
      >
    >,
  ): Promise<ImportJob | undefined> {
    const { errors, ...rest } = patch;
    const [row] = (await this.scoped(orgId)
      .where({ id })
      .update({
        ...rest,
        ...(errors ? { errors: JSON.stringify(errors) } : {}),
      })
      .returning("*")) as ImportJob[];
    return row;
  }

  async paginateJobs(
    orgId: string,
    query: { page: number; pageSize: number; visibleSiteIds: string[] | null },
  ): Promise<PaginateResult<ImportJob>> {
    return this.paginate(orgId, {
      page: query.page,
      pageSize: query.pageSize,
      scope: (q) => {
        if (query.visibleSiteIds) q.whereIn("site_id", query.visibleSiteIds);
      },
      orderBy: [
        { column: "created_at", direction: "desc" },
        { column: "id", direction: "asc" },
      ],
    });
  }
}
