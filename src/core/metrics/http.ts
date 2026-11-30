import { createServer, type Server } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { HttpError } from "../http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { METRICS_CONTENT_TYPE, type MetricsRegistry } from "./registry.js";

/**
 * Whether an Authorization header carries the metrics token. No token
 * configured = open (bind the port privately or keep it off the public
 * load balancer). Compared as sha256 digests in constant time.
 */
export function metricsAuthorized(
  header: string | undefined,
  token: string | null,
): boolean {
  if (!token) return true;
  if (!header?.startsWith("Bearer ")) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(header.slice("Bearer ".length)), digest(token));
}

/**
 * Request count and latency by method, route pattern and status. The route
 * label is the matched Express pattern (`/api/trips/:id/start`), never the
 * raw URL, so ids can't explode the series; anything unmatched is
 * `unmatched`.
 */
export function httpMetrics(registry: MetricsRegistry): RequestHandler {
  const requests = registry.counter(
    "bustrack_http_requests_total",
    "HTTP requests handled, by method, route pattern and status code.",
  );
  const duration = registry.histogram(
    "bustrack_http_request_duration_seconds",
    "HTTP request latency in seconds, by method, route pattern and status code.",
  );
  return (req: Request, res: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    // The router assigns req.route when a route matches; record the pattern
    // with the mount path at that moment (req.baseUrl is reset once an error
    // or next() leaves the nested router, before the response finishes).
    let matched: string | null = null;
    let current: unknown = undefined;
    Object.defineProperty(req, "route", {
      configurable: true,
      enumerable: true,
      get: () => current,
      set(value: unknown) {
        current = value;
        const path = (value as { path?: unknown } | undefined)?.path;
        if (typeof path === "string") {
          matched = `${req.baseUrl}${path === "/" && req.baseUrl ? "" : path}`;
        }
      },
    });
    res.on("finish", () => {
      const route = matched ?? "unmatched";
      const labels = {
        method: req.method,
        route,
        status: String(res.statusCode),
      };
      requests.inc(labels);
      duration.observe(labels, Number(process.hrtime.bigint() - started) / 1e9);
    });
    next();
  };
}

/** `GET /metrics` for the API (mounted outside /api, so the frontend proxy never exposes it). */
export function metricsHandler(
  registry: MetricsRegistry,
  token: string | null,
): RequestHandler {
  return async (req, res) => {
    if (!metricsAuthorized(req.headers.authorization, token)) {
      throw new HttpError(401, MessageKey.AUTH_UNAUTHORIZED);
    }
    res.type(METRICS_CONTENT_TYPE).send(await registry.expose());
  };
}

/**
 * A bare HTTP server for a process without Express (the worker): `GET
 * /metrics` only. Plain-text answers; 401 without the token when one is set.
 */
export function startMetricsServer(opts: {
  registry: MetricsRegistry;
  port: number;
  host?: string;
  token: string | null;
}): Promise<Server> {
  const server = createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (req.method !== "GET" || path !== "/metrics") {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found\n");
      return;
    }
    if (!metricsAuthorized(req.headers.authorization, opts.token)) {
      res
        .writeHead(401, {
          "content-type": "text/plain",
          "www-authenticate": "Bearer",
        })
        .end("unauthorized\n");
      return;
    }
    opts.registry.expose().then(
      (body) =>
        res.writeHead(200, { "content-type": METRICS_CONTENT_TYPE }).end(body),
      () => res.writeHead(500).end(),
    );
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, opts.host, () => resolve(server));
  });
}
