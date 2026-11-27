import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';
import { StreamGroup } from './stream-group.js';

/**
 * Runs against a real Valkey (docker compose `valkey`, host port 6381 by default;
 * override with TEST_VALKEY_PORT). Skipped when none is reachable.
 */
const port = Number(process.env.TEST_VALKEY_PORT ?? 6381);
const redis = new Redis({ port, lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: () => null });
let available = false;
try {
  await redis.connect();
  available = (await redis.ping()) === 'PONG';
} catch {
  available = false;
}

const created: string[] = [];
function groups(maxDeliveries = 3) {
  const stream = `test.stream.${randomUUID()}`;
  created.push(stream, `${stream}.dead`);
  const make = (consumer: string) =>
    new StreamGroup(redis, { stream, group: 'g', consumer, deadLetterStream: `${stream}.dead`, deadLetterMaxLen: 1000 });
  return { stream, a: make('worker-a'), b: make('worker-b'), maxDeliveries };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!available)('StreamGroup against Valkey', () => {
  afterAll(async () => {
    if (created.length) await redis.del(...created);
    redis.disconnect();
  });

  it('redelivers a message a crashed worker read but never acknowledged', async () => {
    const { stream, a, b } = groups();
    await a.ensureGroup();
    await redis.xadd(stream, '*', 'data', '{"n":1}');

    const [read] = await a.readNew(10, 100); // worker A reads, then "crashes"
    expect(read.data).toBe('{"n":1}');
    expect(await b.readNew(10, 100)).toEqual([]); // not redelivered as new

    expect((await b.reclaim(1000, 3)).retry).toEqual([]); // not idle long enough yet
    await sleep(1050);
    const result = await b.reclaim(1000, 3);
    expect(result.retry).toEqual([{ id: read.id, data: '{"n":1}' }]);

    await b.ack([read.id]);
    expect(await redis.xpending(stream, 'g')).toEqual([0, null, null, null]);
  });

  it('moves a message to the dead-letter stream after the delivery limit', async () => {
    const { stream, a, maxDeliveries } = groups(3);
    await a.ensureGroup();
    await redis.xadd(stream, '*', 'data', '{"bad":true}');
    await a.readNew(10, 100); // delivery 1

    let deadLettered = 0;
    for (let i = 0; i < maxDeliveries + 1 && deadLettered === 0; i += 1) {
      await sleep(30);
      const result = await a.reclaim(10, maxDeliveries); // each claim is another delivery
      deadLettered = result.deadLettered;
    }
    expect(deadLettered).toBe(1);

    const dead = await redis.xrange(`${stream}.dead`, '-', '+');
    expect(dead).toHaveLength(1);
    const fields = dead[0][1];
    expect(fields[fields.indexOf('data') + 1]).toBe('{"bad":true}');
    expect(fields[fields.indexOf('reason') + 1]).toBe('failed 3 deliveries');
    expect(await redis.xpending(stream, 'g')).toEqual([0, null, null, null]);
  });

  it('clears a pending message whose entry was trimmed away', async () => {
    const { stream, a } = groups();
    await a.ensureGroup();
    const id = await redis.xadd(stream, '*', 'data', '{}');
    await a.readNew(10, 100);
    await redis.xdel(stream, id!); // what trimming does to an old entry
    await sleep(30);

    const result = await a.reclaim(10, 3);
    expect(result.retry).toEqual([]);
    expect(result.vanished).toBe(1);
    expect(await redis.xpending(stream, 'g')).toEqual([0, null, null, null]);
  });
});
