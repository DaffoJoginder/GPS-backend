import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import type { FileStorage } from "../../../core/storage/index.js";
import { validateBody } from "../../../core/validation/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import { createReportController } from "../controller/index.js";
import { createReportRepos } from "../report.repos.js";
import { ReportService } from "../report.service.js";
import { exportBodySchema } from "../report.validation.js";

/**
 * /api/reports: catalogue and previews (report.view), exports and their
 * download links (report.export). The file itself is fetched with the
 * single-use link, no Bearer token.
 */
export function createReportRouter(
  db: Knex,
  guards: AuthGuards,
  deps: { storage: FileStorage },
): Router {
  const controller = createReportController(
    new ReportService(
      createReportRepos(db),
      deps.storage,
      getConfig().telemetry.liveOfflineSeconds,
    ),
  );
  const view = guards.requirePermission("report.view");
  const exporter = guards.requirePermission("report.export");
  const router = Router();
  router.get("/reports", view, controller.catalogue);
  router.get("/reports/exports", exporter, controller.listExports);
  router.get("/reports/exports/:id", exporter, controller.getExport);
  router.post(
    "/reports/exports/:id/download-link",
    exporter,
    controller.downloadLink,
  );
  router.get("/reports/exports/:id/file", controller.file);
  router.get("/reports/:code", view, controller.preview);
  router.post(
    "/reports/:code/exports",
    exporter,
    validateBody(exportBodySchema, MessageKey.REPORT_INVALID_REQUEST),
    controller.createExport,
  );
  return router;
}
