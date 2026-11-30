import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import type { Knex } from "knex";
import { createApiRouter, type ApiDeps } from "./api.router.js";
import { getConfig } from "./config.js";
import { getDb } from "./core/db/index.js";
import { notFoundHandler, errorHandler } from "./core/http/index.js";
import { createRequestLogger } from "./core/logger/index.js";
import { auditRequestContext } from "./core/audit/index.js";
import {
  createMetricsRegistry,
  httpMetrics,
  metricsHandler,
  type MetricsRegistry,
} from "./core/metrics/index.js";

/** Routes whose JSON body may be up to 1 MB. */
const BULK_JSON_PATHS = /^\/api\/trips\/[^/]+\/attendance\/batch$/;
/**
 * Routes that read their raw body themselves: signed webhooks (the HMAC
 * covers the exact bytes) and file uploads (streamed to storage with the
 * size limit enforced as bytes arrive, after authentication).
 */
const RAW_BODY_PATHS = /^\/api\/(webhooks\/|files$)/;

export function createApp(
  deps: { db?: Knex; metrics?: MetricsRegistry } & ApiDeps = {},
) {
  const app = express();
  const config = getConfig();
  // Behind a load balancer req.ip must be the client (per-IP throttles); TRUST_PROXY = hop count.
  app.set("trust proxy", config.trustProxy);
  app.use(createRequestLogger());
  if (config.metrics.enabled) {
    // Prometheus: request count/latency by route pattern; GET /metrics sits
    // outside /api, so the frontend's /api proxy never exposes it.
    const registry = deps.metrics ?? createMetricsRegistry();
    app.use(httpMetrics(registry));
    app.get("/metrics", metricsHandler(registry, config.metrics.token));
  }
  // IP + user agent for audit entries recorded anywhere in the request.
  app.use(auditRequestContext);
  app.use(helmet());
  app.use(cors({ origin: getConfig().corsOrigins, credentials: true }));
  // 100 kB bodies everywhere except the few routes that take bulk JSON
  // (offline attendance batches); CSV uploads are read by their route with
  // their own byte cap (core/http readTextBody).
  const json = express.json({ limit: "100kb" });
  const bulkJson = express.json({ limit: "1mb" });
  app.use((req, res, next) =>
    RAW_BODY_PATHS.test(req.path)
      ? next()
      : BULK_JSON_PATHS.test(req.path)
        ? bulkJson(req, res, next)
        : json(req, res, next),
  );
  app.use(cookieParser());
  app.use("/api", createApiRouter(deps.db ?? getDb(), deps));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
