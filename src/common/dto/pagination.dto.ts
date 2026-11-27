import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

/** ?page=&limit=&sort=&q= — the list contract shared by every module. */
export class PaginationQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  page = 1;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 20;

  /** `field` or `-field` for descending. */
  @IsOptional() @IsString()
  sort?: string;

  /** Free-text search term. */
  @IsOptional() @IsString()
  q?: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export function paginate<T>(data: T[], total: number, query: PaginationQueryDto): Paginated<T> {
  return { data, meta: { page: query.page, limit: query.limit, total } };
}

export const SORT_DIRECTIONS = ['ASC', 'DESC'] as const;

export function parseSort(sort: string | undefined, allowed: string[], fallback: string) {
  if (!sort) return { field: fallback, direction: 'ASC' as const };
  const direction = sort.startsWith('-') ? ('DESC' as const) : ('ASC' as const);
  const field = sort.replace(/^-/, '');
  return { field: allowed.includes(field) ? field : fallback, direction };
}
