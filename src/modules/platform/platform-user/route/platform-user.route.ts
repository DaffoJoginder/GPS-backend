import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createPlatformUserController } from "../controller/index.js";
import type { PlatformUsersService } from "../platform-user.service.js";
import {
  invitePlatformUserSchema,
  platformUserStatusSchema,
  updatePlatformUserSchema,
} from "../platform-user.validation.js";

/** /api/platform/users — platform.user.manage. */
export function createPlatformUserRouter(
  guards: AuthGuards,
  users: PlatformUsersService,
): Router {
  const controller = createPlatformUserController(users);
  const manage = guards.requirePermission("platform.user.manage");
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.PLATFORM_INVALID_REQUEST);

  const router = Router();
  router.get("/", manage, controller.list);
  router.post("/", manage, body(invitePlatformUserSchema), controller.invite);
  router.get("/:id", manage, controller.get);
  router.patch(
    "/:id",
    manage,
    body(updatePlatformUserSchema),
    controller.update,
  );
  router.post(
    "/:id/status",
    manage,
    body(platformUserStatusSchema),
    controller.setStatus,
  );
  router.post("/:id/resend-invite", manage, controller.resendInvite);
  return router;
}
