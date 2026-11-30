import type { ErrorRequestHandler } from "express";
import { HttpError } from "./http-error.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { getLogger } from "../logger/index.js";

/**
 * Mounted once, last, in app.ts. Express 5 forwards a rejected/thrown error from
 * any async route handler here automatically — no `next(err)` needed in controllers.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      success: false,
      error: { messageKey: err.messageKey, ...err.extra },
    });
    return;
  }

  // body-parser (express.json) failures: an oversized or malformed body is
  // the client's fault, not a 500.
  const type = (err as { type?: unknown } | null)?.type;
  if (type === "entity.too.large") {
    res.status(413).json({
      success: false,
      error: { messageKey: MessageKey.HTTP_PAYLOAD_TOO_LARGE },
    });
    return;
  }
  if (type === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      error: { messageKey: MessageKey.HTTP_BAD_REQUEST },
    });
    return;
  }

  getLogger().error({ err }, "Unhandled error");
  res.status(500).json({
    success: false,
    error: { messageKey: MessageKey.HTTP_INTERNAL_ERROR },
  });
};
