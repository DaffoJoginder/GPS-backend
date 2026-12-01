import type { Knex } from "knex";
import type { Filter } from "./base.repository.js";
import {
  paginateQuery,
  type PaginateOptions,
  type PaginateResult,
} from "./paginate-query.js";

export interface TenantRow {
  id: string;
  organization_id: string;
}

/**
 * Data access for a table with an `organization_id` column. Every method
 * takes the caller's orgId and always filters (or, for insert, sets) it, so
 * no tenant row can be read or changed by id alone. It deliberately does not
 * extend BaseRepository, whose un-scoped finders a subclass would inherit.
 * A subclass that must look a row up across organisations (e.g. by an
 * unguessable token hash) adds an explicitly named method for it.
 */
export class TenantRepository<T extends TenantRow> {
  constructor(
    protected readonly db: Knex,
    protected readonly table: string,
  ) {}

  /** The table filtered to one organisation; the base of every query here. */
  protected scoped(orgId: string): Knex.QueryBuilder {
    if (!orgId) {
      throw new Error(`${this.table}: an orgId is required`);
    }
    return this.db(this.table).where(`${this.table}.organization_id`, orgId);
  }

  async find(orgId: string, filter: Filter<T> = {}): Promise<T[]> {
    return (await this.scoped(orgId).where(filter)) as T[];
  }

  async findOne(orgId: string, filter: Filter<T> = {}): Promise<T | undefined> {
    return (await this.scoped(orgId).where(filter).first()) as T | undefined;
  }

  async findById(orgId: string, id: string): Promise<T | undefined> {
    return this.findOne(orgId, { id } as Filter<T>);
  }

  async findByIds(orgId: string, ids: string[]): Promise<T[]> {
    if (ids.length === 0) {
      return [];
    }
    return (await this.scoped(orgId).whereIn(`${this.table}.id`, ids)) as T[];
  }

  async count(orgId: string, filter: Filter<T> = {}): Promise<number> {
    const [row] = (await this.scoped(orgId)
      .where(filter)
      .count({ count: "*" })) as { count: string }[];
    return Number(row?.count ?? 0);
  }

  async insert(
    orgId: string,
    row: Omit<T, "id" | "organization_id">,
  ): Promise<T> {
    if (!orgId) {
      throw new Error(`${this.table}: an orgId is required`);
    }
    const [created] = (await this.db(this.table)
      .insert({ ...row, organization_id: orgId })
      .returning("*")) as T[];
    return created;
  }

  /** `organization_id` in the patch is ignored: a row never moves between organisations. */
  async update(
    orgId: string,
    id: string,
    patch: Partial<Omit<T, "id" | "organization_id">>,
  ): Promise<T | undefined> {
    const safe: Partial<T> = { ...(patch as Partial<T>) };
    delete safe.organization_id;
    if (Object.keys(safe).length === 0) {
      return this.findById(orgId, id);
    }
    const [updated] = (await this.scoped(orgId)
      .where({ id })
      .update(safe)
      .returning("*")) as T[];
    return updated;
  }

  async delete(orgId: string, id: string): Promise<boolean> {
    const deleted = (await this.scoped(orgId).where({ id }).del()) as number;
    return deleted > 0;
  }

  async paginate(
    orgId: string,
    options: PaginateOptions<T>,
  ): Promise<PaginateResult<T>> {
    return paginateQuery<T>(this.scoped(orgId), options);
  }
}
