import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createPlanController } from "../controller/index.js";
import type { PlansService } from "../plan.service.js";
import { createPlanSchema, updatePlanSchema } from "../plan.validation.js";

/**
 * /api/platform/plans. Reading needs any of plan, org or billing management
 * (the create-organisation and change-plan forms pick a plan); writing needs
 * platform.plan.manage.
 */
export function createPlanRouter(
  guards: AuthGuards,
  plans: PlansService,
): Router {
  const controller = createPlanController(plans);
  const read = guards.requireAnyPermission(
    "platform.plan.manage",
    "platform.org.manage",
    "platform.billing.manage",
  );
  const manage = guards.requirePermission("platform.plan.manage");
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.PLATFORM_INVALID_REQUEST);

  const router = Router();
  router.get("/", read, controller.list);
  router.post("/", manage, body(createPlanSchema), controller.create);
  router.get("/:id", read, controller.get);
  router.patch("/:id", manage, body(updatePlanSchema), controller.update);
  return router;
}
