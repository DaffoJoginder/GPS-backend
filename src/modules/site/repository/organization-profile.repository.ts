import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { OrganizationProfileRow } from "../site.model.js";

const COLUMNS = [
  "id",
  "slug",
  "name",
  "industry",
  "timezone",
  "logo_url",
  "logo_file_id",
  "contact_email",
  "contact_phone",
  "default_settings",
];

/**
 * The caller's own organisation row. The organisation id *is* the tenant, so
 * every method takes it and nothing here can reach another organisation.
 */
export class OrganizationProfileRepository {
  constructor(private readonly db: Knex) {}

  private own(orgId: string): Knex.QueryBuilder {
    if (!orgId) throw new Error("organizations: an orgId is required");
    return this.db(Tables.ORGANIZATIONS).where({ id: orgId });
  }

  async get(orgId: string): Promise<OrganizationProfileRow | undefined> {
    return (await this.own(orgId).first(COLUMNS)) as
      OrganizationProfileRow | undefined;
  }

  async update(
    orgId: string,
    patch: Partial<Omit<OrganizationProfileRow, "id" | "slug" | "industry">>,
  ): Promise<OrganizationProfileRow | undefined> {
    const [row] = (await this.own(orgId)
      .update({ ...patch, updated_at: this.db.fn.now() })
      .returning(COLUMNS)) as OrganizationProfileRow[];
    return row;
  }

  /**
   * Row-locks the organisation until the transaction ends, so concurrent
   * creates that check a plan limit (sites, vehicles) run one at a time.
   */
  async lock(orgId: string): Promise<void> {
    await this.own(orgId).forUpdate().first("id");
  }
}
