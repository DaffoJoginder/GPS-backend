import type { Request } from "express";
import { HttpError } from "./http-error.js";
import type { MessageKey } from "../../i18n/message-keys.js";

/**
 * Reads a raw request body as UTF-8 text, refusing it with 413 `tooLarge` as
 * soon as more than `maxBytes` arrive (a declared Content-Length over the cap
 * is refused before reading). Memory stays bounded by `maxBytes`, unlike an
 * unbounded buffer of the whole upload (review: unbounded CSV upload). The
 * rest of an oversized body is drained, not buffered.
 */
export function readTextBody(
  req: Request,
  maxBytes: number,
  tooLarge: MessageKey,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.resume();
      reject(new HttpError(413, tooLarge));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let refused = false;
    req.on("data", (chunk: Buffer | string) => {
      if (refused) return;
      const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      size += buffer.length;
      if (size > maxBytes) {
        refused = true;
        chunks.length = 0;
        reject(new HttpError(413, tooLarge));
        return;
      }
      chunks.push(buffer);
    });
    req.on("end", () => {
      if (!refused) {
        resolve(
          Buffer.concat(chunks)
            .toString("utf8")
            .replace(/^\uFEFF/, ""),
        );
      }
    });
    req.on("error", (error) => {
      if (!refused) reject(error);
    });
  });
}
