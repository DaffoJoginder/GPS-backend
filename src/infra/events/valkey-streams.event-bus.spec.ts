import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { RedisService } from '../../common/redis/redis.service.js';
import { ValkeyStreamsEventBus } from './valkey-streams.event-bus.js';

function setup(maxLen: number | undefined) {
  const xadd = vi.fn(async () => '1-0');
  const redis = { client: { xadd } } as unknown as RedisService;
  const config = { get: vi.fn(() => maxLen) } as unknown as ConfigService;
  return { bus: new ValkeyStreamsEventBus(redis, config), xadd };
}

const event = { id: 'e1', name: 'alert.created.v1', organizationId: 'org-1', payload: { a: 1 } };

describe('ValkeyStreamsEventBus trimming', () => {
  it('trims events.bus approximately to the configured length', async () => {
    const { bus, xadd } = setup(5000);
    await bus.publish(event as never);
    expect(xadd).toHaveBeenCalledWith(
      'events.bus', 'MAXLEN', '~', 5000, '*',
      'eventId', 'e1', 'name', 'alert.created.v1', 'organizationId', 'org-1', 'payload', '{"a":1}',
    );
  });

  it('defaults to 100,000 when not configured', async () => {
    const { bus, xadd } = setup(undefined);
    await bus.publish(event as never);
    expect(xadd.mock.calls[0].slice(0, 4)).toEqual(['events.bus', 'MAXLEN', '~', 100_000]);
  });

  it('does not trim when set to 0', async () => {
    const { bus, xadd } = setup(0);
    await bus.publish(event as never);
    expect(xadd.mock.calls[0].slice(0, 2)).toEqual(['events.bus', '*']);
  });
});
