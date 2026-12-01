import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createSubscriptionController } from "../controller/index.js";
import type { SubscriptionsService } from "../subscription.service.js";
import { changeSubscriptionSchema } from "../subscription.validation.js";

/** /api/platform/organizations/:id/subscriptions — platform.billing.manage. */
export function createSubscriptionRouter(
  guards: AuthGuards,
  subscriptions: SubscriptionsService,
): Router {
  const controller = createSubscriptionController(subscriptions);
  const billing = guards.requirePermission("platform.billing.manage");

  const router = Router({ mergeParams: true });
  router.get("/", billing, controller.history);
  router.post(
    "/",
    billing,
    validateBody(changeSubscriptionSchema, MessageKey.PLATFORM_INVALID_REQUEST),
    controller.change,
  );
  return router;
}
