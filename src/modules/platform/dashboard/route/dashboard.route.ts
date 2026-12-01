import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { createDashboardController } from "../controller/index.js";
import type { DashboardService } from "../dashboard.service.js";

/** /api/platform/dashboard — platform.dashboard.view. */
export function createDashboardRouter(
  guards: AuthGuards,
  dashboard: DashboardService,
): Router {
  const controller = createDashboardController(dashboard);
  const router = Router();
  router.get(
    "/",
    guards.requirePermission("platform.dashboard.view"),
    controller.kpis,
  );
  return router;
}
