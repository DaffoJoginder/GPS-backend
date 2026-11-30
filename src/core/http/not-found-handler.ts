import type { RequestHandler } from "express";
import { MessageKey } from "../../i18n/message-keys.js";

/** Mounted after every route, before errorHandler: turns Express's default HTML 404 into JSON. */
export const notFoundHandler: RequestHandler = (_req, res) => {
  res
    .status(404)
    .json({ success: false, error: { messageKey: MessageKey.HTTP_NOT_FOUND } });
};
