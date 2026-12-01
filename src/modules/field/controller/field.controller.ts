import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import { sendSuccess, uuidParam } from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { FieldService } from "../field.service.js";

const tripId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRANSPORT_TRIP_NOT_FOUND);

export function createFieldController(field: FieldService) {
  return {
    async today(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await field.todayTrips(getActor(req)));
    },

    async trip(req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await field.trip(getActor(req), tripId(req)));
    },
  };
}
