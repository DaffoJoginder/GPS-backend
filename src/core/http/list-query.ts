import type { Request } from "express";
import { HttpError } from "./http-error.js";
import { MessageKey } from "../../i18n/message-keys.js";

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/** Always arrays, even for a single value — `WHERE IN` with one value filters the same as `WHERE =`. */
export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  filters: Record<string, string[]>;
}

export interface ParseListQueryOptions {
  /** Query params accepted as filters; anything else present on `req.query` is ignored. */
  filterKeys: string[];
}

function parseBoundedInt(
  value: unknown,
  fallback: number,
  max: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
    throw new HttpError(400, MessageKey.LIST_QUERY_INVALID);
  }
  return parsed;
}

function parseFilterValues(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value];
  return raw
    .flatMap((entry) => (typeof entry === "string" ? entry.split(",") : []))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/** Reads `page`/`pageSize`/`search`/allow-listed filters from `req.query` into one typed shape. */
export function parseListQuery(
  req: Request,
  options: ParseListQueryOptions,
): ListQuery {
  const page = parseBoundedInt(
    req.query.page,
    DEFAULT_PAGE,
    Number.MAX_SAFE_INTEGER,
  );
  const pageSize = parseBoundedInt(
    req.query.pageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );

  const rawSearch = req.query.search;
  const search =
    typeof rawSearch === "string" && rawSearch.trim().length > 0
      ? rawSearch.trim()
      : undefined;

  const filters: Record<string, string[]> = {};
  for (const key of options.filterKeys) {
    if (req.query[key] === undefined) {
      continue;
    }
    const values = parseFilterValues(req.query[key]);
    if (values.length > 0) {
      filters[key] = values;
    }
  }

  return { page, pageSize, search, filters };
}
