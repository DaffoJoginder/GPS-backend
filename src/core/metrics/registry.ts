/**
 * A small Prometheus text-format (0.0.4) registry: counters, gauges and
 * histograms with labels, plus collectors that refresh gauges on scrape.
 *
 * Hand-written rather than prom-client: the backend needs only these three
 * types, the format is a few lines of text, and keeping it in-house avoids a
 * runtime dependency (and its default global registry, which makes tests
 * share state). Label values are escaped; metric and label names are fixed
 * strings in our code.
 */

export type Labels = Record<string, string | number>;

const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;

function escapeLabel(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function labelKey(labels: Labels = {}): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}="${escapeLabel(String(labels[k]))}"`)
    .join(",");
}

function formatValue(value: number): string {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "+Inf";
  if (value === -Infinity) return "-Inf";
  return String(value);
}

function sample(name: string, key: string, value: number): string {
  return `${name}${key ? `{${key}}` : ""} ${formatValue(value)}`;
}

interface Metric {
  readonly name: string;
  render(): string[];
}

abstract class Base implements Metric {
  constructor(
    readonly name: string,
    readonly help: string,
    readonly type: "counter" | "gauge" | "histogram",
  ) {
    if (!NAME.test(name)) throw new Error(`invalid metric name ${name}`);
  }

  protected header(): string[] {
    return [
      `# HELP ${this.name} ${this.help.replace(/\n/g, " ")}`,
      `# TYPE ${this.name} ${this.type}`,
    ];
  }

  abstract render(): string[];
}

export class Counter extends Base {
  private readonly values = new Map<string, number>();

  constructor(name: string, help: string) {
    super(name, help, "counter");
  }

  inc(labels: Labels = {}, by = 1): void {
    const key = labelKey(labels);
    this.values.set(key, (this.values.get(key) ?? 0) + by);
  }

  /** For counters mirrored from a component's own running totals. */
  setTotal(labels: Labels, value: number): void {
    this.values.set(labelKey(labels), value);
  }

  get(labels: Labels = {}): number {
    return this.values.get(labelKey(labels)) ?? 0;
  }

  render(): string[] {
    return [
      ...this.header(),
      ...[...this.values].map(([k, v]) => sample(this.name, k, v)),
    ];
  }
}

export class Gauge extends Base {
  private values = new Map<string, number>();

  constructor(name: string, help: string) {
    super(name, help, "gauge");
  }

  set(labels: Labels, value: number): void {
    this.values.set(labelKey(labels), value);
  }

  get(labels: Labels = {}): number | undefined {
    return this.values.get(labelKey(labels));
  }

  /** Drops every series (a collector re-sets the current ones). */
  reset(): void {
    this.values = new Map();
  }

  render(): string[] {
    return [
      ...this.header(),
      ...[...this.values].map(([k, v]) => sample(this.name, k, v)),
    ];
  }
}

export const DEFAULT_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
];

export class Histogram extends Base {
  private readonly series = new Map<
    string,
    { labels: Labels; counts: number[]; sum: number; count: number }
  >();

  constructor(
    name: string,
    help: string,
    private readonly buckets: number[] = DEFAULT_BUCKETS,
  ) {
    super(name, help, "histogram");
  }

  observe(labels: Labels, value: number): void {
    const key = labelKey(labels);
    let s = this.series.get(key);
    if (!s) {
      s = { labels, counts: this.buckets.map(() => 0), sum: 0, count: 0 };
      this.series.set(key, s);
    }
    this.buckets.forEach((le, i) => {
      if (value <= le) s.counts[i] += 1;
    });
    s.sum += value;
    s.count += 1;
  }

  render(): string[] {
    const lines = this.header();
    for (const s of this.series.values()) {
      this.buckets.forEach((le, i) => {
        lines.push(
          sample(
            `${this.name}_bucket`,
            labelKey({ ...s.labels, le: formatValue(le) }),
            s.counts[i],
          ),
        );
      });
      lines.push(
        sample(
          `${this.name}_bucket`,
          labelKey({ ...s.labels, le: "+Inf" }),
          s.count,
        ),
      );
      const key = labelKey(s.labels);
      lines.push(sample(`${this.name}_sum`, key, s.sum));
      lines.push(sample(`${this.name}_count`, key, s.count));
    }
    return lines;
  }
}

export type Collector = () => Promise<void> | void;

/** One process's metrics; `expose()` runs the collectors, then renders. */
export class MetricsRegistry {
  private readonly metrics = new Map<string, Metric>();
  private readonly collectors: Collector[] = [];

  private add<M extends Metric>(metric: M): M {
    if (this.metrics.has(metric.name)) {
      throw new Error(`metric already registered: ${metric.name}`);
    }
    this.metrics.set(metric.name, metric);
    return metric;
  }

  counter(name: string, help: string): Counter {
    return this.add(new Counter(name, help));
  }

  gauge(name: string, help: string): Gauge {
    return this.add(new Gauge(name, help));
  }

  histogram(name: string, help: string, buckets?: number[]): Histogram {
    return this.add(new Histogram(name, help, buckets));
  }

  /** Runs on every scrape, before rendering (refresh gauges from Postgres, Valkey …). */
  collect(collector: Collector): void {
    this.collectors.push(collector);
  }

  /**
   * The exposition text. A failing collector doesn't fail the scrape: its
   * gauges keep their last values and `bustrack_metrics_collector_errors_total`
   * counts the failure.
   */
  async expose(): Promise<string> {
    const results = await Promise.allSettled(
      this.collectors.map(async (c) => c()),
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed > 0) {
      const errors = this.metrics.get(
        "bustrack_metrics_collector_errors_total",
      );
      if (errors instanceof Counter) errors.inc({}, failed);
    }
    return `${[...this.metrics.values()].flatMap((m) => m.render()).join("\n")}\n`;
  }
}

/** A registry with process metrics (memory, CPU, uptime, heap) and the collector-error counter. */
export function createMetricsRegistry(): MetricsRegistry {
  const registry = new MetricsRegistry();
  registry
    .counter(
      "bustrack_metrics_collector_errors_total",
      "Scrape-time collectors that failed (their gauges keep the last values).",
    )
    .inc({}, 0);
  const start = registry.gauge(
    "process_start_time_seconds",
    "Start time of the process since the Unix epoch in seconds.",
  );
  const rss = registry.gauge(
    "process_resident_memory_bytes",
    "Resident memory size in bytes.",
  );
  const heap = registry.gauge(
    "nodejs_heap_used_bytes",
    "V8 heap used in bytes.",
  );
  const cpu = registry.counter(
    "process_cpu_seconds_total",
    "User and system CPU time spent in seconds.",
  );
  const started = Date.now() / 1000 - process.uptime();
  registry.collect(() => {
    const memory = process.memoryUsage();
    start.set({}, Math.round(started));
    rss.set({}, memory.rss);
    heap.set({}, memory.heapUsed);
    const usage = process.cpuUsage();
    cpu.setTotal({}, (usage.user + usage.system) / 1e6);
  });
  return registry;
}

export const METRICS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";
