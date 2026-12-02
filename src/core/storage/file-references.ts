import type { Knex } from "knex";
import type { Actor } from "../authorization/index.js";
import { Tables } from "../db/index.js";
import { HttpError } from "../http/index.js";
import { TenantRepository } from "../repository/index.js";
import { MessageKey } from "../../i18n/message-keys.js";

/** An uploaded file as a record refers to it (rider/staff photo, org logo). */
export interface StoredFileRow {
  id: string;
  organization_id: string;
  purpose: string;
  original_name: string;
  mime: string;
  size_bytes: number;
  storage_key: string;
}

/**
 * Read-only access to `files` for the modules whose records point at an
 * upload (passenger, staff, organisation). The system module owns the
 * table and the uploads themselves.
 */
export class FileReferences extends TenantRepository<StoredFileRow> {
  constructor(db: Knex) {
    super(db, Tables.FILES);
  }

  /**
   * Checks that `fileId` can be referenced as `purpose` by this caller: the
   * file exists in the caller's organisation with that purpose (else 400
   * file.notFound naming `field`), and the caller holds `permission`
   * (else 403). Null clears a reference and needs no check.
   */
  async assertUsable(
    actor: Actor,
    orgId: string,
    fileId: string | null,
    purpose: "ORG_LOGO" | "PASSENGER_PHOTO" | "STAFF_PHOTO",
    permission: string,
    field: string,
  ): Promise<void> {
    if (fileId === null) return;
    if (!actor.permissions.has(permission)) {
      throw new HttpError(403, MessageKey.AUTH_FORBIDDEN);
    }
    const row = await this.findById(orgId, fileId);
    if (!row || row.purpose !== purpose) {
      throw new HttpError(400, MessageKey.FILE_NOT_FOUND, { field });
    }
  }
}
