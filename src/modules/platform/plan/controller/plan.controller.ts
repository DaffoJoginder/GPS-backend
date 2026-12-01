import type { Request, Response } from "express";
import { parseListQuery, sendSuccess } from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { PlansService } from "../plan.service.js";
import type { CreatePlanBody, UpdatePlanBody } from "../plan.validation.js";

const planId = (req: Request) =>
  uuidParam(req, "id", MessageKey.PLATFORM_PLAN_NOT_FOUND);

export function createPlanController(plans: PlansService) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, { filterKeys: ["industry", "active"] });
      const result = await plans.list(query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async get(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await plans.detail(planId(req)));
    },

    async create(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 201, await plans.create(req.body as CreatePlanBody));
    },

    async update(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await plans.update(planId(req), req.body as UpdatePlanBody),
      );
    },
  };
}
