import { Inject, Injectable, Logger } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../../../../infra/events/event-bus.port.js';
import { OUTBOX_STORE, type OutboxEventRecord, type OutboxStore } from '../persistence/outbox.store.js';

const STALE_MS = 30_000;

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    @Inject(OUTBOX_STORE) private readonly store: OutboxStore,
    @Inject(EVENT_BUS) private readonly bus: EventBus,
  ) {}

  async enqueue(input: { organizationId?: string | null; name: string; payload: Record<string, unknown> }) {
    return this.store.insertEvent({
      organizationId: input.organizationId ?? null,
      name: input.name,
      payload: input.payload,
    });
  }

  /**
   * Claim → publish → mark PUBLISHED.
   * Seen-set + stream id make a crash mid-publish neither lose nor duplicate.
   */
  async publishBatch(limit = 20) {
    await this.store.reclaimStale(new Date(Date.now() - STALE_MS));
    const pending = await this.store.findPending(limit);
    let published = 0;
    for (const row of pending) {
      const claimed = await this.store.claimEvent(row.id, row.attempts + 1);
      if (!claimed) continue;
      try {
        if (row.streamId) {
          await this.store.markPublished(row.id, { publishedAt: new Date() });
          published += 1;
          continue;
        }
        const streamId = await this.publishOnce(row);
        await this.store.markPublished(row.id, { publishedAt: new Date(), streamId });
        published += 1;
      } catch (error) {
        this.logger.warn(`outbox ${row.id} failed: ${(error as Error).message}`);
        await this.store.markPending(row.id);
      }
    }
    return { claimed: pending.length, published };
  }

  async stats() {
    return this.store.countByStatus();
  }

  private async publishOnce(row: OutboxEventRecord) {
    const first = await this.bus.tryClaim(row.id);
    if (!first) return row.streamId ?? 'deduped';
    return this.bus.publish({
      id: row.id,
      name: row.name,
      organizationId: row.organizationId,
      payload: row.payload,
    });
  }
}
