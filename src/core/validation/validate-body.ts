import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { HttpError } from "../http/index.js";
import type { MessageKey } from "../../i18n/message-keys.js";

/**
 * Parses and replaces `req.body` with the schema's output on success; throws
 * `HttpError(400, messageKey)` on failure — same status/messageKey a hand-written
 * guard would have used, so this is a drop-in replacement, not a contract change.
 */
export function validateBody<T>(schema: ZodType<T>, messageKey: MessageKey) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      throw new HttpError(400, messageKey);
    }
    req.body = result.data;
    next();
  };
}
