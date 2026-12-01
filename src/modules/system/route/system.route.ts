import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import { AuditRepository } from "../../../core/audit/index.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import type { FileStorage } from "../../../core/storage/index.js";
import { AuditService } from "../audit.service.js";
import { createSystemController } from "../controller/index.js";
import { FileService } from "../file.service.js";
import { AuditLogsRepository, FilesRepository } from "../repository/index.js";

/**
 * /api/audit-logs (audit.view, org-wide), /api/platform/audit-logs
 * (platform.org.manage or platform.user.manage) and /api/files (tenant
 * users; the purpose's permission is checked before the body is read).
 */
export function createSystemRouter(
  db: Knex,
  guards: AuthGuards,
  deps: { storage: FileStorage },
): Router {
  const controller = createSystemController(
    new AuditService(new AuditLogsRepository(db)),
    new FileService(
      new FilesRepository(db),
      new AuditRepository(db),
      deps.storage,
      getConfig().storage.uploadMaxBytes,
    ),
  );
  const tenant = guards.requireAuth("tenant");
  const router = Router();
  router.get(
    "/audit-logs",
    guards.requirePermission("audit.view"),
    controller.tenantAudit,
  );
  router.get(
    "/platform/audit-logs",
    guards.requireAnyPermission("platform.org.manage", "platform.user.manage"),
    controller.platformAudit,
  );
  router.post("/files", tenant, controller.upload);
  router.get("/files/:id", tenant, controller.meta);
  router.get("/files/:id/content", tenant, controller.content);
  return router;
}
