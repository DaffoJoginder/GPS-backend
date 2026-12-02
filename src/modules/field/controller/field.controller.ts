import { pipeline } from "node:stream/promises";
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

    /** The image bytes (no envelope), like GET /api/files/:id/content. */
    async rosterPhoto(req: Request, res: Response): Promise<void> {
      const { file, stream } = await field.rosterPhoto(
        getActor(req),
        uuidParam(req, "tripId", MessageKey.TRANSPORT_TRIP_NOT_FOUND),
        uuidParam(req, "passengerId", MessageKey.PASSENGER_NOT_FOUND),
      );
      res.status(200);
      res.setHeader("Content-Type", file.mime);
      res.setHeader("Content-Length", String(file.size_bytes));
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=300");
      await pipeline(stream, res);
    },
  };
}
