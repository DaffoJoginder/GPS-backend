import type { Knex } from "knex";

export interface PaginateOptions<T> {
  page: number;
  pageSize: number;
  search?: string;
  searchColumns?: (keyof T)[];
  /** One or more values per column — `WHERE IN`, so one value filters the same as several. */
  filters?: Partial<Record<keyof T, unknown[]>>;
  /** Extra conditions a subclass adds (e.g. a `NOT EXISTS`); applied before counting. */
  scope?: (query: Knex.QueryBuilder) => void;
  /** Sort for the page query only (not the count); later entries break ties. */
  orderBy?: OrderBy<T>[];
}

export interface OrderBy<T> {
  column: keyof T;
  direction: "asc" | "desc";
  /** Compare `lower(column)`, so "apple" sorts before "Banana". */
  ignoreCase?: boolean;
}

export interface PaginateResult<T> {
  data: T[];
  total: number;
}

/** One page of `base` plus the total row count; shared by BaseRepository and TenantRepository. */
export async function paginateQuery<T>(
  base: Knex.QueryBuilder,
  options: PaginateOptions<T>,
): Promise<PaginateResult<T>> {
  const {
    page,
    pageSize,
    search,
    searchColumns = [],
    filters = {},
    scope,
    orderBy = [],
  } = options;

  let scoped = base;
  const filterEntries = Object.entries(filters) as [
    string,
    unknown[] | undefined,
  ][];
  for (const [column, values] of filterEntries) {
    if (values && values.length > 0) {
      scoped = scoped.whereIn(column, values as Knex.Value[]);
    }
  }
  if (search && searchColumns.length > 0) {
    const term = `%${search}%`;
    scoped = scoped.where((builder) => {
      for (const column of searchColumns) {
        builder.orWhereILike(column as string, term);
      }
    });
  }

  scope?.(scoped);

  const countRows = (await scoped.clone().count({ count: "*" })) as {
    count: string;
  }[];
  const ordered = scoped.clone();
  for (const { column, direction, ignoreCase } of orderBy) {
    if (ignoreCase) {
      ordered.orderByRaw(`lower(??) ${direction}`, [column as string]);
    } else {
      ordered.orderBy(column as string, direction);
    }
  }
  const data = (await ordered
    .limit(pageSize)
    .offset((page - 1) * pageSize)) as T[];

  return { data, total: Number(countRows[0]?.count ?? 0) };
}
