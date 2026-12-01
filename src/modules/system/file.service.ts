import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import type { Request } from "express";
import { auditActor, type AuditLog } from "../../core/audit/index.js";
import { getActorOrgId, type Actor } from "../../core/authorization/index.js";
import { HttpError } from "../../core/http/index.js";
import type { FileStorage } from "../../core/storage/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { PURPOSE_RULES, safeFileName, type FilePurpose } from "./file-sniff.js";
import type { FileRow, FilesRepository } from "./repository/index.js";
import { UploadGuard } from "./upload-guard.js";

export interface FileView {
  id: string;
  purpose: string;
  name: string;
  mime: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

function toFileView(row: FileRow): FileView {
  return {
    id: row.id,
    purpose: row.purpose,
    name: row.original_name,
    mime: row.mime,
    sizeBytes: row.size_bytes,
    createdAt: new Date(row.created_at).toISOString(),
    url: `/api/files/${row.id}/content`,
  };
}

/**
 * Authenticated uploads straight into storage (no presigned URL, so no
 * upload token to leak or replay). Checks run in this order: token and
 * permission (route guard + `assertMay`), declared length, then — while the
 * bytes stream — the size cap and the sniffed type.
 */
export class FileService {
  constructor(
    private readonly files: FilesRepository,
    private readonly audit: AuditLog,
    private readonly storage: FileStorage,
    private readonly maxBytes: number,
  ) {}

  private assertMay(actor: Actor, permission: string | null): void {
    if (permission && !actor.permissions.has(permission)) {
      throw new HttpError(403, MessageKey.AUTH_FORBIDDEN);
    }
  }

  async upload(
    actor: Actor,
    purpose: FilePurpose,
    name: string | undefined,
    req: Request,
  ): Promise<FileView> {
    const orgId = getActorOrgId(actor);
    const rule = PURPOSE_RULES[purpose];
    this.assertMay(actor, rule.upload);
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > this.maxBytes) {
      req.resume(); // drain, never buffer
      throw new HttpError(413, MessageKey.FILE_TOO_LARGE);
    }
    const guard = new UploadGuard(this.maxBytes, rule.mimes);
    const key = `files/${orgId}/${randomUUID()}`;
    // pipe (not pipeline): a refusal must not destroy the socket, so the
    // client still gets its 413/415; the rest of the body is drained.
    // Storage attaches its own listeners only after preparing the target,
    // and a tiny refused body can fail before that: keep the guard's error.
    let refusal: unknown = null;
    guard.on("error", (error) => {
      refusal ??= error;
    });
    req.pipe(guard);
    req.once("close", () => {
      if (!req.complete) guard.destroy(new Error("upload aborted"));
    });
    let sizeBytes: number;
    try {
      ({ sizeBytes } = await this.storage.write(key, guard));
    } catch (error) {
      req.unpipe(guard);
      req.resume();
      throw refusal instanceof HttpError ? refusal : error;
    }
    const row = await this.files.insert(orgId, {
      purpose,
      original_name: safeFileName(name),
      mime: guard.mime!,
      size_bytes: sizeBytes,
      sha256: guard.sha256,
      storage_key: key,
      created_by: actor.userId,
      created_at: new Date(),
    });
    await this.audit.record({
      orgId,
      actor: auditActor(actor),
      action: "FILE_UPLOADED",
      entityType: "file",
      entityId: row.id,
      data: { purpose, mime: row.mime, sizeBytes, sha256: row.sha256 },
    });
    return toFileView(row);
  }

  private async load(actor: Actor, id: string): Promise<FileRow> {
    const row = await this.files.findById(getActorOrgId(actor), id);
    const rule = row && PURPOSE_RULES[row.purpose as FilePurpose];
    if (!row || !rule || (rule.read && !actor.permissions.has(rule.read))) {
      throw new HttpError(404, MessageKey.FILE_NOT_FOUND);
    }
    return row;
  }

  async meta(actor: Actor, id: string): Promise<FileView> {
    return toFileView(await this.load(actor, id));
  }

  async content(
    actor: Actor,
    id: string,
  ): Promise<{ row: FileRow; stream: Readable }> {
    const row = await this.load(actor, id);
    const stream = await this.storage.open(row.storage_key);
    if (!stream) throw new HttpError(404, MessageKey.FILE_NOT_FOUND);
    return { row, stream };
  }
}
