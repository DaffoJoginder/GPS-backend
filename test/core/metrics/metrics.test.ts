import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { loadConfig, resetConfig, setConfig } from "../../../src/config.js";
import {
  MetricsRegistry,
  createMetricsRegistry,
  metricsAuthorized,
  startMetricsServer,
} from "../../../src/core/metrics/index.js";

function withMetrics(
  metrics: Partial<ReturnType<typeof loadConfig>["metrics"]>,
) {
  const config = loadConfig(process.env);
  setConfig({ ...config, metrics: { ...config.metrics, ...metrics } });
}

afterEach(() => resetConfig());

describe("MetricsRegistry", () => {
  it("renders counters, gauges and histograms in the Prometheus text format", async () => {
    const r = new MetricsRegistry();
    const c = r.counter("t_requests_total", "Requests.");
    const g = r.gauge("t_queue", "Queue depth.");
    const h = r.histogram("t_latency_seconds", "Latency.", [0.1, 1]);
    c.inc({ route: "/a", status: "200" });
    c.inc({ status: "200", route: "/a" }, 2);
    g.set({ name: 'we"ird\\label\n' }, 3);
    h.observe({ route: "/a" }, 0.05);
    h.observe({ route: "/a" }, 0.5);
    h.observe({ route: "/a" }, 5);
    let collected = 0;
    r.collect(() => {
      collected += 1;
    });
    const text = await r.expose();
    expect(collected).toBe(1);
    expect(text).toContain("# TYPE t_requests_total counter");
    expect(text).toContain('t_requests_total{route="/a",status="200"} 3');
    expect(text).toContain('t_queue{name="we\\"ird\\\\label\\n"} 3');
    expect(text).toContain('t_latency_seconds_bucket{le="0.1",route="/a"} 1');
    expect(text).toContain('t_latency_seconds_bucket{le="1",route="/a"} 2');
    expect(text).toContain('t_latency_seconds_bucket{le="+Inf",route="/a"} 3');
    expect(text).toContain('t_latency_seconds_count{route="/a"} 3');
    expect(text).toContain('t_latency_seconds_sum{route="/a"} 5.55');
    expect(() => r.counter("t_queue", "dup")).toThrow(/already/);
    expect(() => r.gauge("bad-name", "x")).toThrow(/invalid/);
  });

  it("keeps serving when a collector fails, and counts the failure", async () => {
    const r = createMetricsRegistry();
    r.collect(() => {
      throw new Error("db down");
    });
    const text = await r.expose();
    expect(text).toContain("bustrack_metrics_collector_errors_total 1");
    expect(text).toContain("process_resident_memory_bytes");
  });

  it("checks the bearer token only when one is configured", () => {
    expect(metricsAuthorized(undefined, null)).toBe(true);
    expect(metricsAuthorized(undefined, "s3cret")).toBe(false);
    expect(metricsAuthorized("Bearer nope", "s3cret")).toBe(false);
    expect(metricsAuthorized("Bearer s3cret", "s3cret")).toBe(true);
  });
});

describe("API GET /metrics", () => {
  it("counts requests by method, route pattern and status", async () => {
    withMetrics({ token: null });
    const app = createApp();
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/does-not-exist").expect(404);
    await request(app)
      .post(`/api/trips/${crypto.randomUUID()}/start`)
      .expect(401);

    const res = await request(app).get("/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^text\/plain; version=0.0.4/);
    expect(res.text).toContain(
      'bustrack_http_requests_total{method="GET",route="/api/health",status="200"} 2',
    );
    expect(res.text).toContain(
      'bustrack_http_requests_total{method="GET",route="unmatched",status="404"} 1',
    );
    expect(res.text).toContain(
      'bustrack_http_requests_total{method="POST",route="/api/trips/:id/start",status="401"} 1',
    );
    expect(res.text).toMatch(
      /bustrack_http_request_duration_seconds_bucket\{le="\+Inf",method="GET",route="\/api\/health",status="200"\} 2/,
    );
    // Raw ids never become labels.
    expect(res.text).not.toMatch(/route="\/api\/trips\/[0-9a-f]{8}-/);
  });

  it("requires the bearer token when METRICS_TOKEN is set", async () => {
    withMetrics({ token: "s3cret" });
    const app = createApp();
    const denied = await request(app).get("/metrics");
    expect(denied.status).toBe(401);
    expect(denied.body.error.messageKey).toBe("auth.unauthorized");
    const ok = await request(app)
      .get("/metrics")
      .set("Authorization", "Bearer s3cret");
    expect(ok.status).toBe(200);
    expect(ok.text).toContain("bustrack_http_requests_total");
  });

  it("is absent when METRICS_ENABLED=false", async () => {
    withMetrics({ enabled: false });
    expect((await request(createApp()).get("/metrics")).status).toBe(404);
  });
});

describe("startMetricsServer", () => {
  it("serves /metrics on its own port, with the token, and nothing else", async () => {
    const registry = createMetricsRegistry();
    registry.gauge("t_up", "Up.").set({}, 1);
    const server = await startMetricsServer({
      registry,
      port: 0,
      host: "127.0.0.1",
      token: "s3cret",
    });
    try {
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;
      expect((await fetch(`${base}/metrics`)).status).toBe(401);
      expect((await fetch(`${base}/other`)).status).toBe(404);
      const ok = await fetch(`${base}/metrics`, {
        headers: { Authorization: "Bearer s3cret" },
      });
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain("t_up 1");
    } finally {
      server.close();
    }
  });
});
