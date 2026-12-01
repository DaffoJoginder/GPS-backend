import type { Knex } from "knex";
import {
  paginateQuery,
  type PaginateOptions,
  type PaginateResult,
} from "./paginate-query.js";

export type Filter<T> = Partial<T>;

/**
 * Generic data-access layer over a Knex table. Services call these methods
 * instead of building Knex queries inline, so the query builder is never
 * referenced outside this folder.
 */
export class BaseRepository<T extends { id: string }> {
  constructor(
    protected readonly db: Knex,
    protected readonly table: string,
  ) {}

  /**
   * Knex's query-builder generics can't track an arbitrary wrapped row type `T`
   * through chained `.where().insert().returning()` calls, so the untyped
   * builder is used internally and every method's own return type is the
   * single cast boundary back to `T`.
   */
  protected query(): Knex.QueryBuilder {
    return this.db(this.table);
  }

  async find(filter: Filter<T> = {}): Promise<T[]> {
    return (await this.query().where(filter)) as T[];
  }

  async findOne(filter: Filter<T> = {}): Promise<T | undefined> {
    return (await this.query().where(filter).first()) as T | undefined;
  }

  async findById(id: string): Promise<T | undefined> {
    return this.findOne({ id } as Filter<T>);
  }

  async findByIds(ids: string[]): Promise<T[]> {
    if (ids.length === 0) {
      return [];
    }
    return (await this.query().whereIn("id", ids)) as T[];
  }

  async insert(row: Omit<T, "id"> | T): Promise<T> {
    const [created] = (await this.query().insert(row).returning("*")) as T[];
    return created;
  }

  async update(id: string, patch: Partial<T>): Promise<T | undefined> {
    const [updated] = (await this.query()
      .where({ id })
      .update(patch)
      .returning("*")) as T[];
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const deletedCount = (await this.query().where({ id }).del()) as number;
    return deletedCount > 0;
  }

  async paginate(options: PaginateOptions<T>): Promise<PaginateResult<T>> {
    return paginateQuery<T>(this.query(), options);
  }
}
