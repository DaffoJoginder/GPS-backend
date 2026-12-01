import pino, { type Logger } from "pino";
import { getConfig } from "../../config.js";

let instance: Logger | undefined;

/**
 * Lazily-created shared logger (mirrors `db.ts`'s `getDb`/`setDb` pattern). Lazy
 * so creating it never races `server.ts`'s `setConfig()` call at boot, or a
 * test's `setConfig()` in `beforeAll`.
 */
export function getLogger(): Logger {
  if (!instance) {
    const config = getConfig();
    instance = pino({
      level: config.logLevel,
      // Pretty-printing needs a worker thread (pino-pretty, dev-only dependency);
      // never enabled in production, where it also isn't installed.
      transport:
        process.env.NODE_ENV === "production"
          ? undefined
          : { target: "pino-pretty" },
      // A token in a header must never reach a log line.
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "res.headers['set-cookie']",
      ],
    });
  }
  return instance;
}

export function resetLogger(): void {
  instance = undefined;
}
