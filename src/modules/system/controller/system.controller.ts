import type { Request, Response } from "express";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { getActor } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { auditQuerySchema, type AuditService } from "../audit.service.js";
import { FILE_PURPOSES } from "../file-sniff.js";
import type { FileService } from "../file.service.js";

const uploadQuery = z.object({
  purpose: z.enum(FILE_PURPOSES),
  name: z.string().max(500).optional(),
});

const fileId = (req: Request) =>
  uuidParam(req, "id", MessageKey.FILE_NOT_FOUND);

function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_");
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export function createSystemController(
  audit: AuditService,
  files: FileService,
) {
  function auditQuery(req: Request) {
    const parsed = auditQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new HttpError(400, MessageKey.AUDIT_INVALID_REQUEST);
    }
    return { query: parsed.data, ...parseListQuery(req, { filterKeys: [] }) };
  }

  return {
    async tenantAudit(req: Request, res: Response): Promise<void> {
      const { query, page, pageSize } = auditQuery(req);
      const result = await audit.tenantList(
        getActor(req),
        query,
        page,
        pageSize,
      );
      sendSuccess(res, 200, result.data, result.meta);
    },

    async platformAudit(req: Request, res: Response): Promise<void> {
      const { query, page, pageSize } = auditQuery(req);
      const result = await audit.platformList(query, page, pageSize);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async upload(req: Request, res: Response): Promise<void> {
      const parsed = uploadQuery.safeParse(req.query);
      if (!parsed.success) {
        req.resume();
        throw new HttpError(400, MessageKey.FILE_INVALID_REQUEST);
      }
      sendSuccess(
        res,
        201,
        await files.upload(
          getActor(req),
          parsed.data.purpose,
          parsed.data.name,
          req,
        ),
      );
    },

    async meta(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await files.meta(getActor(req), fileId(req)));
    },

    async content(req: Request, res: Response): Promise<void> {
      const { row, stream } = await files.content(getActor(req), fileId(req));
      res.status(200);
      res.setHeader("Content-Type", row.mime);
      res.setHeader("Content-Length", String(row.size_bytes));
      res.setHeader(
        "Content-Disposition",
        contentDisposition(row.original_name),
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=300");
      await pipeline(stream, res);
    },
  };
}
