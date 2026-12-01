import type { Request, Response } from "express";
import { sendSuccess } from "../../core/http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";

/** Liveness: the process is up and serving HTTP. Used by the Docker healthcheck. */
export function getHealth(_req: Request, res: Response): void {
  sendSuccess(res, 200, { messageKey: MessageKey.HEALTH_OK, status: "ok" });
}
