import type { Knex } from "knex";
import { Tables } from "../../../core/db/index.js";
import { TenantRepository } from "../../../core/repository/index.js";

export interface FileRow {
  id: string;
  organization_id: string;
  purpose: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  sha256: string;
  storage_key: string;
  created_by: string | null;
  created_at: Date;
}

export class FilesRepository extends TenantRepository<FileRow> {
  constructor(db: Knex) {
    super(db, Tables.FILES);
  }
}
