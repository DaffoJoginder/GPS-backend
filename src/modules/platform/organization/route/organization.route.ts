import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createOrganizationController } from "../controller/index.js";
import type { OrganizationsService } from "../organization.service.js";
import {
  createOrganizationSchema,
  organizationStatusSchema,
  updateOrganizationSchema,
} from "../organization.validation.js";

/** /api/platform/organizations — platform.org.manage (the picker also billing/device staff). */
export function createOrganizationRouter(
  guards: AuthGuards,
  orgs: OrganizationsService,
): Router {
  const controller = createOrganizationController(orgs);
  const manage = guards.requirePermission("platform.org.manage");
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.PLATFORM_INVALID_REQUEST);

  const router = Router();
  router.get("/", manage, controller.list);
  router.post("/", manage, body(createOrganizationSchema), controller.create);
  // Before "/:id", so "options" isn't read as an id.
  router.get(
    "/options",
    guards.requireAnyPermission(
      "platform.org.manage",
      "platform.billing.manage",
      "platform.device.manage",
    ),
    controller.options,
  );
  router.get("/:id", manage, controller.get);
  router.patch(
    "/:id",
    manage,
    body(updateOrganizationSchema),
    controller.update,
  );
  router.post(
    "/:id/status",
    manage,
    body(organizationStatusSchema),
    controller.changeStatus,
  );
  return router;
}
