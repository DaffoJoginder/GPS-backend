import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../common/redis/redis.service.js';
import type { DomainEvent, EventBus } from './event-bus.port.js';

const STREAM = 'events.bus';

@Injectable()
export class ValkeyStreamsEventBus implements EventBus {
  constructor(
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async tryClaim(eventId: string) {
    const result = await this.redis.client.set(`outbox:seen:${eventId}`, '1', 'EX', 86_400, 'NX');
    return result === 'OK';
  }

  async publish(event: DomainEvent) {
    const fields = [
      'eventId',
      event.id,
      'name',
      event.name,
      'organizationId',
      event.organizationId ?? '',
      'payload',
      JSON.stringify(event.payload),
    ];
    // Trim in the same command so the stream can't grow forever. `~` makes it
    // approximate, which Valkey does at almost no cost per write.
    const maxLen = this.config.get<number>('redis.eventBusMaxLen') ?? 100_000;
    const streamId =
      maxLen > 0
        ? await this.redis.client.xadd(STREAM, 'MAXLEN', '~', maxLen, '*', ...fields)
        : await this.redis.client.xadd(STREAM, '*', ...fields);
    if (!streamId) throw new Error('Event bus did not return a stream id');
    return streamId;
  }
}
