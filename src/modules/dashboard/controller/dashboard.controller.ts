import type { Request, Response } from "express";
import { z } from "zod";
import { getActor } from "../../../core/authorization/index.js";
import { HttpError, sendSuccess } from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { DashboardService } from "../dashboard.service.js";

const querySchema = z.object({ siteId: z.uuid().optional() });

export function createDashboardController(dashboard: DashboardService) {
  return {
    async summary(req: Request, res: Response): Promise<void> {
      const parsed = querySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new HttpError(400, MessageKey.DASHBOARD_INVALID_REQUEST);
      }
      sendSuccess(
        res,
        200,
        await dashboard.summary(getActor(req), parsed.data.siteId),
      );
    },
  };
}
