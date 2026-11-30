import type { Request, Response } from "express";
import { HttpError, sendSuccess } from "../../../../core/http/index.js";
import { MessageKey } from "../../../../i18n/message-keys.js";
import {
  GATEWAY_STREAMS,
  type GatewayService,
  type GatewayStream,
} from "../gateway.service.js";

const DEFAULT_COUNT = 25;
const MAX_COUNT = 100;

function streamParam(req: Request): GatewayStream {
  const raw = req.query.stream ?? "positions";
  if (
    typeof raw !== "string" ||
    !(GATEWAY_STREAMS as readonly string[]).includes(raw)
  ) {
    throw new HttpError(400, MessageKey.PLATFORM_INVALID_REQUEST);
  }
  return raw as GatewayStream;
}

function countParam(req: Request): number {
  const raw = req.query.count;
  if (raw === undefined) return DEFAULT_COUNT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_COUNT) {
    throw new HttpError(400, MessageKey.PLATFORM_INVALID_REQUEST);
  }
  return value;
}

export function createGatewayController(gateway: GatewayService) {
  return {
    async health(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await gateway.health());
    },

    async metrics(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await gateway.metrics());
    },

    async sessions(_req: Request, res: Response): Promise<void> {
      sendSuccess(res, 200, await gateway.sessions());
    },

    async events(req: Request, res: Response): Promise<void> {
      sendSuccess(
        res,
        200,
        await gateway.events(streamParam(req), countParam(req)),
      );
    },
  };
}
