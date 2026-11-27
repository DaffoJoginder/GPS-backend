import { describe, expect, it, vi } from 'vitest';
import { TelemetryConsumerService } from './telemetry-consumer.service.js';
import { TransientLocateError } from './lbs/unwired-labs.client.js';
import type { StreamMessage } from './stream/stream-group.js';

const NOW = Date.now();
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

type Live = Record<string, unknown> | null;

function setup(opts: { live?: Live; locate?: () => Promise<unknown>; noLocator?: boolean; throttled?: boolean } = {}) {
  const store = {
    findDeviceByImei: vi.fn(async () => ({ id: 'dev-1' })),
    findActiveInstallByDevice: vi.fn(async () => ({ vehicleId: 'veh-1' })),
    findVehicleById: vi.fn(async () => ({ id: 'veh-1', organizationId: 'org-1', schoolId: 'sch-1', registrationNumber: 'KA01' })),
    findLiveStatus: vi.fn(async () => opts.live ?? null),
    insertPositions: vi.fn(async () => undefined),
    upsertLiveStatus: vi.fn(async () => undefined),
  };
  const redisData = new Map<string, string>(opts.throttled ? [['lbs:last:veh-1', '1']] : []);
  const redis = {
    client: {
      get: vi.fn(async (k: string) => (k.startsWith('imei:vehicle:') ? 'veh-1' : (redisData.get(k) ?? null))),
      set: vi.fn(async (k: string, v: string) => void redisData.set(k, v)),
    },
  };
  const config = {
    get: vi.fn((key: string) => ({ 'lbs.gpsFreshSeconds': 300, 'lbs.minIntervalSeconds': 120 })[key]),
  };
  const service = new TelemetryConsumerService(config as never, redis as never, store as never, {} as never, {} as never);
  const locate = vi.fn(opts.locate ?? (async () => ({ kind: 'found', lat: 22.59, lng: 113.86, accuracyM: 900, fallback: null })));
  const published: unknown[] = [];
  const group = { ack: vi.fn(async () => undefined), deadLetter: vi.fn(async () => undefined), opts: { stream: 'x' } };
  const internals = service as unknown as Record<string, unknown> & {
    processLbs(m: StreamMessage): Promise<void>;
    processPosition(m: StreamMessage): Promise<void>;
    flush(): Promise<void>;
  };
  internals.lbsGroup = group;
  internals.positionGroup = group;
  internals.lbsLocator = opts.noLocator ? null : { locate };
  internals.publish = vi.fn(async (_org: string, payload: unknown) => void published.push(payload));
  return { internals, store, group, locate, published, redisData };
}

const scan = (overrides: Record<string, unknown> = {}): StreamMessage => ({
  id: '1-0',
  data: JSON.stringify({
    v: 1,
    imei: '868020041127464',
    protocol: 'G17',
    deviceTime: iso(5_000),
    isHistorical: false,
    radio: 'gsm',
    mcc: 460,
    mnc: 0,
    cells: [{ lac: 9779, cid: 3723, signal: -53 }],
    wifi: [],
    ...overrides,
  }),
});

describe('telemetry consumer: LBS scans', () => {
  it('locates a scan and stores / publishes it as an approximate LBS position', async () => {
    const { internals, store, group, published, redisData } = setup({
      live: { recordedAt: new Date(NOW - 20 * 60_000), locationSource: 'GPS', movementState: 'MOVING', tripId: 't1', routeId: 'r1', ignition: true, batteryVoltage: 4.1, gsmSignal: 3 },
    });
    await internals.processLbs(scan());

    expect(store.insertPositions).toHaveBeenCalledWith([
      expect.objectContaining({ source: 'LBS', accuracyM: 900, gpsValid: false, speedKmph: null, lat: 22.59, lng: 113.86, movementState: 'MOVING' }),
    ]);
    expect(store.upsertLiveStatus).toHaveBeenCalledWith(
      expect.objectContaining({ locationSource: 'LBS', accuracyM: 900, tripId: 't1', routeId: 'r1', ignition: true, batteryVoltage: 4.1 }),
    );
    expect(published[0]).toMatchObject({
      type: 'vehicle.position',
      rooms: ['org:org-1', 'school:sch-1', 'vehicle:veh-1', 'route:r1'],
      data: { source: 'LBS', accuracyM: 900 },
    });
    expect(group.ack).toHaveBeenCalledWith(['1-0']);
    expect(redisData.get('lbs:last:veh-1')).toBe('1'); // throttle set
  });

  it('skips the lookup while a recent GPS fix exists', async () => {
    const { internals, locate, group } = setup({ live: { recordedAt: new Date(NOW - 60_000), locationSource: 'GPS', movementState: 'MOVING' } });
    await internals.processLbs(scan());
    expect(locate).not.toHaveBeenCalled();
    expect(group.ack).toHaveBeenCalled();
  });

  it('skips the lookup inside the per-vehicle interval', async () => {
    const { internals, locate } = setup({ throttled: true });
    await internals.processLbs(scan());
    expect(locate).not.toHaveBeenCalled();
  });

  it('skips historical scans and scans older than the live position', async () => {
    const a = setup();
    await a.internals.processLbs(scan({ isHistorical: true }));
    expect(a.locate).not.toHaveBeenCalled();
    const b = setup({ live: { recordedAt: new Date(NOW), locationSource: 'LBS', movementState: 'STOPPED' } });
    await b.internals.processLbs(scan());
    expect(b.locate).not.toHaveBeenCalled();
  });

  it('acknowledges without a lookup when no token is configured', async () => {
    const { internals, group, store } = setup({ noLocator: true });
    await internals.processLbs(scan());
    expect(group.ack).toHaveBeenCalled();
    expect(store.insertPositions).not.toHaveBeenCalled();
  });

  it('leaves the scan pending on a transient provider error, without throttling the vehicle', async () => {
    const { internals, group, redisData } = setup({
      locate: async () => {
        throw new TransientLocateError('Rate Limited Second');
      },
    });
    await internals.processLbs(scan());
    expect(group.ack).not.toHaveBeenCalled();
    expect(redisData.has('lbs:last:veh-1')).toBe(false);
    expect(internals.consecutiveFailures).toBe(0); // provider trouble doesn't slow GPS
  });

  it('does not reject a GPS fix as a "jump" from an earlier LBS estimate ~2 km away', async () => {
    const { internals, store } = setup({
      live: { lat: 22.61, lng: 113.86, recordedAt: new Date(NOW - 30_000), satellites: null, gpsValid: false, locationSource: 'LBS', movementState: 'STOPPED' },
    });
    await internals.processPosition({
      id: '9-0',
      data: JSON.stringify({ v: 1, imei: '868020041127464', deviceTime: iso(10_000), lat: 22.59, lng: 113.86, satellites: 9, gpsValid: true, isHistorical: true }),
    });
    await internals.flush();
    expect(store.insertPositions).toHaveBeenCalledWith([expect.objectContaining({ lat: 22.59 })]);
  });
});
