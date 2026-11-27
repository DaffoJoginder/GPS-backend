import { describe, expect, it, vi } from 'vitest';
import { TelemetryConsumerService } from './telemetry-consumer.service.js';
import type { StreamMessage } from './stream/stream-group.js';

/**
 * At-least-once delivery: a position's stream message is acknowledged only
 * after its insert succeeds. Historical positions are used because they are
 * persisted without the live side effects (trip, alerts, publish).
 */
function setup(opts: { insertFails?: boolean; deviceKnown?: boolean } = {}) {
  const inserted: unknown[][] = [];
  let failInsert = opts.insertFails ?? false;
  const store = {
    findDeviceByImei: vi.fn(async () => (opts.deviceKnown === false ? null : { id: 'dev-1' })),
    findActiveInstallByDevice: vi.fn(async () => ({ vehicleId: 'veh-1' })),
    findVehicleById: vi.fn(async () => ({ id: 'veh-1', organizationId: 'org-1', schoolId: null, registrationNumber: 'KA01' })),
    findLiveStatus: vi.fn(async () => null),
    insertPositions: vi.fn(async (rows: unknown[]) => {
      if (failInsert) throw new Error('connection refused');
      inserted.push(rows);
    }),
  };
  const redis = { client: { get: vi.fn(async () => 'veh-1'), set: vi.fn(async () => 'OK') } };
  const service = new TelemetryConsumerService(
    { get: vi.fn() } as never,
    redis as never,
    store as never,
    {} as never,
    {} as never,
  );
  const group = {
    ack: vi.fn(async (_ids: string[]) => undefined),
    deadLetter: vi.fn(async (_m: StreamMessage, _reason: string) => undefined),
    opts: { stream: 'gps.position.v1' },
  };
  const internals = service as unknown as {
    positionGroup: typeof group;
    processPosition(message: StreamMessage): Promise<void>;
    flush(): Promise<void>;
    consecutiveFailures: number;
  };
  internals.positionGroup = group;
  return {
    internals,
    group,
    store,
    inserted,
    setInsertFails: (value: boolean) => (failInsert = value),
  };
}

const position = (id: string, deviceTime = '2026-11-27T05:00:00.000Z'): StreamMessage => ({
  id,
  data: JSON.stringify({
    v: 1,
    imei: '359710049000001',
    protocol: 'GT06N',
    deviceTime,
    lat: 28.6,
    lng: 77.2,
    satellites: 9,
    gpsValid: true,
    isHistorical: true,
  }),
});

describe('telemetry consumer delivery', () => {
  it('acknowledges a position only after its batch is inserted', async () => {
    const { internals, group, inserted } = setup();
    await internals.processPosition(position('1-0'));
    expect(group.ack).not.toHaveBeenCalled();

    await internals.flush();
    expect(inserted).toHaveLength(1);
    expect(group.ack).toHaveBeenCalledWith(['1-0']);
  });

  it('leaves messages unacknowledged when the insert fails, then saves them on retry', async () => {
    const { internals, group, inserted, setInsertFails } = setup({ insertFails: true });
    await internals.processPosition(position('1-0'));
    await internals.flush();
    expect(group.ack).not.toHaveBeenCalled();
    expect(internals.consecutiveFailures).toBe(1);

    // Redelivery of the same message must get past the deduper and be saved.
    setInsertFails(false);
    await internals.processPosition(position('1-0'));
    await internals.flush();
    expect(inserted).toHaveLength(1);
    expect(group.ack).toHaveBeenCalledWith(['1-0']);
    expect(internals.consecutiveFailures).toBe(0);
  });

  it('acknowledges at once a position dropped on purpose (unknown device)', async () => {
    const { internals, group, store } = setup({ deviceKnown: false });
    await internals.processPosition(position('2-0'));
    expect(group.ack).toHaveBeenCalledWith(['2-0']);
    expect(store.insertPositions).not.toHaveBeenCalled();
  });

  it('acknowledges a true duplicate without inserting it twice', async () => {
    const { internals, group, inserted } = setup();
    await internals.processPosition(position('3-0'));
    await internals.processPosition(position('3-1')); // same device + time, new message
    expect(group.ack).toHaveBeenCalledWith(['3-1']);
    await internals.flush();
    expect(inserted[0]).toHaveLength(1);
    expect(group.ack).toHaveBeenCalledWith(['3-0']);
  });

  it('leaves a message pending when handling throws (e.g. the database is down)', async () => {
    const { internals, group, store } = setup();
    store.findDeviceByImei.mockRejectedValueOnce(new Error('connection refused'));
    await internals.processPosition(position('4-0'));
    expect(group.ack).not.toHaveBeenCalled();
    expect(internals.consecutiveFailures).toBe(1);
  });

  it('dead-letters a message that is not valid JSON', async () => {
    const { internals, group } = setup();
    await internals.processPosition({ id: '5-0', data: '{not json' });
    expect(group.deadLetter).toHaveBeenCalledWith({ id: '5-0', data: '{not json' }, 'unparseable JSON');
  });
});
