import type { Request, Response } from "express";
import { sendSuccess } from "../../../../core/http/index.js";
import type { DashboardService } from "../dashboard.service.js";

export function createDashboardController(dashboard: DashboardService) {
  return {
    async kpis(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await dashboard.kpis());
    },
  };
}
