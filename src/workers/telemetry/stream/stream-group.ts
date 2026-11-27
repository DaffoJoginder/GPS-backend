import type { Redis } from 'ioredis';

/** One message from a gateway stream: its stream ID and the raw `data` field (JSON text). */
export interface StreamMessage {
  id: string;
  /** null when the entry has no `data` field. */
  data: string | null;
}

export interface StreamGroupOptions {
  stream: string;
  group: string;
  consumer: string;
  /** Where messages go after too many failed deliveries, e.g. `gps.position.v1.dead`. */
  deadLetterStream: string;
  /** Approximate cap on the dead-letter stream (XADD MAXLEN ~). */
  deadLetterMaxLen: number;
}

export interface ReclaimResult {
  /** Messages claimed by this consumer, to be processed again. */
  retry: StreamMessage[];
  /** Messages moved to the dead-letter stream (and acknowledged). */
  deadLettered: number;
  /** Pending IDs whose entry had already been trimmed from the stream (acknowledged, nothing to do). */
  vanished: number;
}

/**
 * At-least-once reading of a Valkey stream through a consumer group.
 *
 * A message stays in the group's pending list until `ack()`. If the process
 * crashes or a handler fails, the message is not lost: `reclaim()` finds
 * messages that have been pending longer than `minIdleMs` (from any consumer,
 * including dead ones), claims them for this consumer and returns them for
 * another try. Each claim counts as a delivery; once a message has been
 * delivered `maxDeliveries` times it is copied to the dead-letter stream and
 * acknowledged, so one bad message can't be retried forever.
 */
export class StreamGroup {
  constructor(
    private readonly redis: Redis,
    readonly opts: StreamGroupOptions,
  ) {}

  /** Creates the group (and the stream) if needed. */
  async ensureGroup(): Promise<void> {
    try {
      await this.redis.xgroup('CREATE', this.opts.stream, this.opts.group, '0', 'MKSTREAM');
    } catch (error) {
      if (!(error as Error).message.includes('BUSYGROUP')) throw error;
    }
  }

  /** New messages not yet delivered to any consumer in the group. */
  async readNew(count: number, blockMs: number): Promise<StreamMessage[]> {
    const res = (await this.redis.xreadgroup(
      'GROUP',
      this.opts.group,
      this.opts.consumer,
      'COUNT',
      count,
      'BLOCK',
      blockMs,
      'STREAMS',
      this.opts.stream,
      '>',
    )) as [string, [string, string[]][]][] | null;
    if (!res) return [];
    return res.flatMap(([, entries]) => entries.map(([id, fields]) => toMessage(id, fields)));
  }

  async ack(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.redis.xack(this.opts.stream, this.opts.group, ...ids);
  }

  /** Copies a message to the dead-letter stream with the reason, then acknowledges it. */
  async deadLetter(message: StreamMessage, reason: string, deliveries?: number): Promise<void> {
    await this.redis.xadd(
      this.opts.deadLetterStream,
      'MAXLEN',
      '~',
      this.opts.deadLetterMaxLen,
      '*',
      'data',
      message.data ?? '',
      'originalId',
      message.id,
      'stream',
      this.opts.stream,
      'group',
      this.opts.group,
      'reason',
      reason,
      'deliveries',
      String(deliveries ?? ''),
    );
    await this.ack([message.id]);
  }

  /**
   * Takes over messages pending for at least `minIdleMs`. Those already
   * delivered `maxDeliveries` times are dead-lettered instead of retried.
   */
  async reclaim(minIdleMs: number, maxDeliveries: number, limit = 100): Promise<ReclaimResult> {
    const result: ReclaimResult = { retry: [], deadLettered: 0, vanished: 0 };
    // Extended XPENDING: [id, consumer, idleMs, deliveries][]
    const pending = (await this.redis.xpending(
      this.opts.stream,
      this.opts.group,
      'IDLE',
      minIdleMs,
      '-',
      '+',
      limit,
    )) as [string, string, number, number][];
    if (!pending.length) return result;

    const exhausted = pending.filter(([, , , deliveries]) => deliveries >= maxDeliveries);
    const retryIds = pending.filter(([, , , deliveries]) => deliveries < maxDeliveries).map(([id]) => id);

    for (const [id, , , deliveries] of exhausted) {
      const entries = (await this.redis.xrange(this.opts.stream, id, id)) as [string, string[]][];
      if (!entries.length) {
        await this.ack([id]);
        result.vanished += 1;
        continue;
      }
      await this.deadLetter(toMessage(id, entries[0][1]), `failed ${deliveries} deliveries`, deliveries);
      result.deadLettered += 1;
    }

    if (retryIds.length) {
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
      // An ID XCLAIM didn't return was either taken by another worker (leave it)
      // or trimmed from the stream while pending (nothing left to retry: clear it).
      const trimmed: string[] = [];
      for (const id of retryIds.filter((candidate) => !found.has(candidate))) {
        const entries = (await this.redis.xrange(this.opts.stream, id, id)) as [string, string[]][];
        if (!entries.length) trimmed.push(id);
      }
      await this.ack(trimmed);
      result.vanished += trimmed.length;
    }
    return result;
  }
}

function toMessage(id: string, fields: string[]): StreamMessage {
  const at = fields.indexOf('data');
  return { id, data: at >= 0 ? (fields[at + 1] ?? null) : null };
}
