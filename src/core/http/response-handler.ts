import type { Response } from "express";

/**
 * Every success response goes through here, so the envelope is written in exactly one place.
 * `meta` is a sibling of `data` (list endpoints pass pagination meta here), never nested inside it.
 */
export function sendSuccess(
  res: Response,
  status: number,
  data: unknown,
  meta?: unknown,
): void {
  res
    .status(status)
    .json(
      meta !== undefined
        ? { success: true, data, meta }
        : { success: true, data },
    );
}
