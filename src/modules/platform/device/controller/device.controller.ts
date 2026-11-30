import { getActor } from "../../../../core/authorization/index.js";
import type { Request, Response } from "express";
import { parseListQuery, sendSuccess } from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import { uuidParam } from "../../platform.http.js";
import type { DevicesService } from "../device.service.js";
import type {
  AllocateDevicesBody,
  BulkDevicesBody,
  CreateDeviceBody,
} from "../device.validation.js";

export function createDeviceController(devices: DevicesService) {
  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = parseListQuery(req, {
        filterKeys: ["status", "protocol", "organizationId"],
      });
      const result = await devices.list(query);
      sendSuccess(res, 200, result.data, result.meta);
    },

    async create(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 201, await devices.create(req.body as CreateDeviceBody));
    },

    async bulkCreate(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await devices.bulkCreate(req.body as BulkDevicesBody),
      );
    },

    async allocate(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await devices.allocate(
          getActor(req).userId,
          req.body as AllocateDevicesBody,
        ),
      );
    },

    async deallocate(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await devices.deallocate(
          getActor(req).userId,
          uuidParam(req, "id", MessageKey.PLATFORM_DEVICE_NOT_FOUND),
        ),
      );
    },
  };
}
