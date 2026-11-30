import { Router } from "express";
import type { Knex } from "knex";
import { getConfig } from "../../../config.js";
import type { AuthGuards } from "../../../core/authorization/index.js";
import { createDashboardController } from "../controller/index.js";
import { DashboardService } from "../dashboard.service.js";
import { DashboardRepository } from "../repository/index.js";

/** GET /api/dashboard — report.view (as the old dashboard), scoped to its sites. */
export function createDashboardRouter(db: Knex, guards: AuthGuards): Router {
  const controller = createDashboardController(
    new DashboardService(
      new DashboardRepository(db),
      getConfig().telemetry.liveOfflineSeconds,
    ),
  );
  const router = Router();
  router.get(
    "/dashboard",
    guards.requirePermission("report.view"),
    controller.summary,
  );
  return router;
}
