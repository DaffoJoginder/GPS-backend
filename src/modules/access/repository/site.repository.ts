import type { Knex } from "knex";
import { TenantRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { Site } from "../access.model.js";

/**
 * Sites as role assignment sees them: only sites that aren't deleted, so a
 * deleted site can't be granted. The site module owns everything else.
 */
export class SitesRepository extends TenantRepository<Site> {
  constructor(db: Knex) {
    super(db, Tables.SITES);
  }

  protected override scoped(orgId: string): Knex.QueryBuilder {
    return super.scoped(orgId).whereNull(`${this.table}.deleted_at`);
  }
}
