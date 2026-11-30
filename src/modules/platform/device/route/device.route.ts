import { Router } from "express";
import type { AuthGuards } from "../../../../core/authorization/index.js";
import { validateBody } from "../../../../core/validation/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { createDeviceController } from "../controller/index.js";
import type { DevicesService } from "../device.service.js";
import {
  allocateDevicesSchema,
  bulkDevicesSchema,
  createDeviceSchema,
} from "../device.validation.js";

/** /api/platform/devices — platform.device.manage. */
export function createDeviceRouter(
  guards: AuthGuards,
  devices: DevicesService,
): Router {
  const controller = createDeviceController(devices);
  const manage = guards.requirePermission("platform.device.manage");
  const body = (schema: Parameters<typeof validateBody>[0]) =>
    validateBody(schema, MessageKey.PLATFORM_INVALID_REQUEST);

  const router = Router();
  router.get("/", manage, controller.list);
  router.post("/", manage, body(createDeviceSchema), controller.create);
  router.post("/bulk", manage, body(bulkDevicesSchema), controller.bulkCreate);
  router.post(
    "/allocate",
    manage,
    body(allocateDevicesSchema),
    controller.allocate,
  );
  router.post("/:id/deallocate", manage, controller.deallocate);
  return router;
}
