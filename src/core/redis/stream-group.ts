import type { Redis } from "ioredis";

/** One message from a gateway stream: its ID and the raw `data` field (JSON text). */
export interface StreamMessage {
  id: string;
  /** Null when the entry has no `data` field. */
  data: string | null;
}

export interface StreamGroupOptions {
  stream: string;
  group: string;
  consumer: string;
  /** Where messages go after too many failed deliveries (`<stream>.dead`). */
  deadLetterStream: string;
  /** Approximate cap on the dead-letter stream (XADD MAXLEN ~). */
  deadLetterMaxLen: number;
}

export interface ReclaimResult {
  /** Messages claimed by this consumer, to be processed again. */
  retry: StreamMessage[];
  /** Messages moved to the dead-letter stream (and acknowledged). */
  deadLettered: number;
  /** Pending IDs whose entry was already trimmed from the stream (acknowledged). */
  vanished: number;
}

/**
 * At-least-once reading of a Valkey stream through a consumer group. A message
 * stays pending until `ack()`; `reclaim()` takes over messages pending longer
 * than `minIdleMs` from any consumer (including dead ones) and dead-letters
 * those already delivered `maxDeliveries` times, so one bad message can't be
 * retried forever.
 */
export class StreamGroup {
  constructor(
    private readonly redis: Redis,
    readonly opts: StreamGroupOptions,
  ) {}

  /** Creates the group (and the stream) if needed, reading from the start. */
  async ensureGroup(): Promise<void> {
    try {
      await this.redis.xgroup(
        "CREATE",
        this.opts.stream,
        this.opts.group,
        "0",
        "MKSTREAM",
      );
    } catch (error) {
      if (!(error as Error).message.includes("BUSYGROUP")) throw error;
    }
  }

  /** New messages not yet delivered to any consumer of the group. */
  async readNew(count: number, blockMs: number): Promise<StreamMessage[]> {
    const res = (await this.redis.xreadgroup(
      "GROUP",
      this.opts.group,
      this.opts.consumer,
      "COUNT",
      count,
      "BLOCK",
      blockMs,
      "STREAMS",
      this.opts.stream,
      ">",
    )) as [string, [string, string[]][]][] | null;
    if (!res) return [];
    return res.flatMap(([, entries]) =>
      entries.map(([id, fields]) => toMessage(id, fields)),
    );
  }

  async ack(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.redis.xack(this.opts.stream, this.opts.group, ...ids);
  }

  /** Copies a message to the dead-letter stream with the reason, then acknowledges it. */
  async deadLetter(
    message: StreamMessage,
    reason: string,
    deliveries?: number,
  ): Promise<void> {
    await this.redis.xadd(
      this.opts.deadLetterStream,
      "MAXLEN",
      "~",
      this.opts.deadLetterMaxLen,
      "*",
      "data",
      message.data ?? "",
      "originalId",
      message.id,
      "stream",
      this.opts.stream,
      "group",
      this.opts.group,
      "reason",
      reason,
      "deliveries",
      String(deliveries ?? ""),
    );
    await this.ack([message.id]);
  }

  /** Takes over messages pending ≥ minIdleMs; those delivered maxDeliveries times are dead-lettered. */
  async reclaim(
    minIdleMs: number,
    maxDeliveries: number,
    limit = 100,
  ): Promise<ReclaimResult> {
    const result: ReclaimResult = { retry: [], deadLettered: 0, vanished: 0 };
    const pending = (await this.redis.xpending(
      this.opts.stream,
      this.opts.group,
      "IDLE",
      minIdleMs,
      "-",
      "+",
      limit,
    )) as [string, string, number, number][];
    if (pending.length === 0) return result;

    const retryIds: string[] = [];
    for (const [id, , , deliveries] of pending) {
      if (deliveries < maxDeliveries) {
        retryIds.push(id);
        continue;
      }
      const entry = await this.entry(id);
      if (!entry) {
        await this.ack([id]);
        result.vanished += 1;
        continue;
      }
      await this.deadLetter(
        entry,
        `failed ${deliveries} deliveries`,
        deliveries,
      );
      result.deadLettered += 1;
    }

    if (retryIds.length > 0) {
      // XCLAIM only moves messages still idle ≥ minIdleMs, so two workers can't both take one.
      const claimed = (await this.redis.xclaim(
        this.opts.stream,
        this.opts.group,
        this.opts.consumer,
        minIdleMs,
        ...retryIds,
      )) as ([string, string[]] | null)[];
      const found = new Set<string>();
      for (const entry of claimed) {
        if (!entry) continue;
        found.add(entry[0]);
        result.retry.push(toMessage(entry[0], entry[1]));
      }
      // Not returned: taken by another worker (leave it) or trimmed while pending (clear it).
      const trimmed: string[] = [];
      for (const id of retryIds.filter((candidate) => !found.has(candidate))) {
        if (!(await this.entry(id))) trimmed.push(id);
      }
      await this.ack(trimmed);
      result.vanished += trimmed.length;
    }
    return result;
  }

  /**
   * Metrics: this group's pending count (delivered, not acked), lag (entries
   * not yet delivered to the group; null when the server can't tell) and
   * the dead-letter stream's length. Zeros when the stream doesn't exist.
   */
  async stats(): Promise<{
    pending: number;
    lag: number | null;
    deadLetters: number;
  }> {
    let pending = 0;
    let lag: number | null = 0;
    try {
      const groups = (await this.redis.xinfo(
        "GROUPS",
        this.opts.stream,
      )) as unknown[][];
      for (const raw of groups) {
        const info = new Map<string, unknown>();
        for (let i = 0; i + 1 < raw.length; i += 2) {
          info.set(String(raw[i]), raw[i + 1]);
        }
        if (info.get("name") !== this.opts.group) continue;
        pending = Number(info.get("pending") ?? 0);
        const value = info.get("lag");
        lag = value === null || value === undefined ? null : Number(value);
      }
    } catch (error) {
      if (!(error as Error).message.includes("no such key")) throw error;
    }
    const deadLetters = await this.redis.xlen(this.opts.deadLetterStream);
    return { pending, lag, deadLetters };
  }

  private async entry(id: string): Promise<StreamMessage | undefined> {
    const entries = (await this.redis.xrange(this.opts.stream, id, id)) as [
      string,
      string[],
    ][];
    return entries[0] ? toMessage(entries[0][0], entries[0][1]) : undefined;
  }
}

function toMessage(id: string, fields: string[]): StreamMessage {
  const at = fields.indexOf("data");
  return { id, data: at >= 0 ? (fields[at + 1] ?? null) : null };
}
