import type { Request, Response } from "express";
import { getActor } from "../../../core/authorization/index.js";
import { HttpError, sendSuccess, uuidParam } from "../../../core/http/index.js";
import { MessageKey } from "../../../i18n/message-keys.js";
import type { TrackingService } from "../tracking.service.js";
import {
  distanceQuerySchema,
  historyQuerySchema,
  liveQuerySchema,
} from "../tracking.validation.js";

const vehicleId = (req: Request) =>
  uuidParam(req, "id", MessageKey.TRACKING_VEHICLE_NOT_FOUND);

function query<T>(
  schema: {
    safeParse(v: unknown): { success: true; data: T } | { success: false };
  },
  req: Request,
  invalid: MessageKey,
): T {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, invalid);
  return parsed.data;
}

export function createTrackingController(service: TrackingService) {
  return {
    async live(req: Request, res: Response): Promise<void> {
      const parsed = liveQuerySchema.safeParse(req.query);
      // A malformed site id can't be one the caller reaches.
      if (!parsed.success)
        throw new HttpError(403, MessageKey.ACCESS_SCOPE_OUT_OF_BOUNDS);
      sendSuccess(
        res,
        200,
        await service.live(getActor(req), parsed.data.siteId),
      );
    },

    async vehicleLive(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await service.vehicleLive(getActor(req), vehicleId(req)),
      );
    },

    async history(req: Request, res: Response): Promise<void> {
      const id = vehicleId(req);
      const { from, to } = query(
        historyQuerySchema,
        req,
        MessageKey.TRACKING_HISTORY_RANGE_INVALID,
      );
      sendSuccess(res, 200, await service.history(getActor(req), id, from, to));
    },

    async distance(req: Request, res: Response): Promise<void> {
      const id = vehicleId(req);
      const range = query(
        distanceQuerySchema,
        req,
        MessageKey.TRACKING_DATE_RANGE_INVALID,
      );
      sendSuccess(res, 200, await service.distance(getActor(req), id, range));
    },

    async tripTrack(req: Request, res: Response): Promise<void> {
      const id = uuidParam(req, "id", MessageKey.TRACKING_TRIP_NOT_FOUND);
      sendSuccess(res, 200, await service.tripTrack(getActor(req), id));
    },
  };
}
