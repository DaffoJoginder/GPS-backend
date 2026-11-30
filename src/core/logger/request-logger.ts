import { pinoHttp, type HttpLogger } from "pino-http";
import type { SerializedRequest, SerializedResponse } from "pino";
import { getLogger } from "./logger.js";

/**
 * What a request/response log line keeps: no headers at all (they were most of
 * every line, and any of them can carry something private), so `logger.ts`'s
 * header redaction is only a backstop for other log calls.
 */
export const requestLogSerializers = {
  req: ({ id, method, url, remoteAddress, remotePort }: SerializedRequest) => ({
    id,
    method,
    url,
    remoteAddress,
    remotePort,
  }),
  res: ({ statusCode }: SerializedResponse) => ({ statusCode }),
};

/**
 * A factory, not a module-level instance: building it here would call `getLogger()`
 * (and so `getConfig()`) as soon as `app.ts` is imported — before `server.ts`'s
 * `setConfig()` or a test's `beforeAll` has run. `createApp()` calls this itself.
 */
export function createRequestLogger(): HttpLogger {
  return pinoHttp({
    logger: getLogger(),
    serializers: requestLogSerializers,
    // Prometheus scrapes every few seconds; they'd drown the request log.
    autoLogging: { ignore: (req) => req.url === "/metrics" },
  });
}
