import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import type { PermissionRow } from "../access.model.js";

/** The permissions catalogue (keyed by code, so not a BaseRepository). */
export class PermissionsRepository {
  constructor(private readonly db: Knex) {}

  async listAll(): Promise<PermissionRow[]> {
    return (await this.db(Tables.PERMISSIONS).orderBy(
      "code",
    )) as PermissionRow[];
  }

  async existingCodes(codes: string[]): Promise<Set<string>> {
    if (codes.length === 0) return new Set();
    const rows = (await this.db(Tables.PERMISSIONS)
      .whereIn("code", codes)
      .select("code")) as { code: string }[];
    return new Set(rows.map((row) => row.code));
  }
}
