import type { Request } from "express";
import { HttpError } from "../../core/http/index.js";
import type { MessageKey } from "../../i18n/message-keys.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id can't name anything: answer 404 like an unknown one. */
export function uuidParam(
  req: Request,
  name: string,
  notFound: MessageKey,
): string {
  const id = String(req.params[name]);
  if (!UUID.test(id)) throw new HttpError(404, notFound);
  return id;
}
