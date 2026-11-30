import type { Request, Response } from "express";
import { pipeline } from "node:stream/promises";
import { getActor } from "../../../core/authorization/index.js";
import {
  HttpError,
  parseListQuery,
  sendSuccess,
  uuidParam,
} from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { ReportService } from "../report.service.js";
import { reportParamsSchema, type ExportBody } from "../report.validation.js";

const exportId = (req: Request) =>
  uuidParam(req, "id", MessageKey.REPORT_EXPORT_NOT_FOUND);

export function createReportController(reports: ReportService) {
  return {
    async catalogue(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, reports.catalogue(getActor(req)));
    },

    async preview(req: Request, res: Response): Promise<void> {
      const parsed = reportParamsSchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(400, MessageKey.REPORT_INVALID_REQUEST);
      }
      const { page, pageSize } = parseListQuery(req, { filterKeys: [] });
      const result = await reports.preview(
        getActor(req),
        String(req.params.code),
        parsed.data,
        page,
        pageSize,
      );
      sendSuccess(res, 200, result.data, result.meta);
    },

    async createExport(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        202,
        await reports.createExport(
          getActor(req),
          String(req.params.code),
          req.body as ExportBody,
        ),
      );
    },

    async listExports(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await reports.listExports(getActor(req)));
    },

    async getExport(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await reports.getExport(getActor(req), exportId(req)),
      );
    },

    async downloadLink(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await reports.downloadLink(getActor(req), exportId(req)),
      );
    },

    /** No Bearer: the single-use token in the link is the authorisation. */
    async file(req: Request, res: Response): Promise<void> {
      const id = uuidParam(req, "id", MessageKey.REPORT_DOWNLOAD_LINK_INVALID);
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await reports.openDownload(id, token);
      res.status(200);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${file.fileName}"`,
      );
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (file.sizeBytes !== null) {
        res.setHeader("Content-Length", String(file.sizeBytes));
      }
      await pipeline(file.stream, res);
    },
  };
}
