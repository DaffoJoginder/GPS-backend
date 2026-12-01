import type { Knex } from "knex";
import { BaseRepository } from "../../../core/repository/index.js";
import { Tables } from "../../../core/db/index.js";
import type { Organization } from "../auth.model.js";

/** `organizations` is the tenant root, so it is looked up by id or slug, never through TenantRepository. */
export class OrganizationsRepository extends BaseRepository<Organization> {
  constructor(db: Knex) {
    super(db, Tables.ORGANIZATIONS);
  }

  async findBySlug(slug: string): Promise<Organization | undefined> {
    return this.findOne({ slug });
  }
}
