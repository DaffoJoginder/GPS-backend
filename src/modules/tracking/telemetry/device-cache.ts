import type { DeviceTarget } from "../tracking.model.js";

const TTL_MS = 60_000;
/** A second eviction this long after an invalidation covers the device transaction committing after its publish. */
const LATE_EVICT_MS = 2_000;
const MAX_ENTRIES = 50_000;

/**
 * IMEI → device/vehicle/organisation, cached for a minute so a fix costs no
 * enrichment query. The device directory publishes an IMEI on every
 * allocate/return/install/uninstall (and `*` after a full sync), and the
 * worker evicts it at once and again two seconds later (the publish happens
 * inside the DB transaction, just before it commits). Unknown IMEIs are
 * cached too, so an unknown tracker can't cost a query per packet.
 */
export class DeviceCache {
  private readonly entries = new Map<
    string,
    { target: DeviceTarget | null; expires: number }
  >();

  constructor(
    private readonly load: (imeis: string[]) => Promise<DeviceTarget[]>,
    private readonly now: () => number = Date.now,
  ) {}

  async resolve(imeis: string[]): Promise<Map<string, DeviceTarget | null>> {
    const result = new Map<string, DeviceTarget | null>();
    const missing: string[] = [];
    const now = this.now();
    for (const imei of new Set(imeis)) {
      const hit = this.entries.get(imei);
      if (hit && hit.expires > now) result.set(imei, hit.target);
      else missing.push(imei);
    }
    if (missing.length > 0) {
      const loaded = new Map(
        (await this.load(missing)).map((t) => [t.imei, t]),
      );
      if (this.entries.size + missing.length > MAX_ENTRIES)
        this.entries.clear();
      for (const imei of missing) {
        const target = loaded.get(imei) ?? null;
        this.entries.set(imei, { target, expires: now + TTL_MS });
        result.set(imei, target);
      }
    }
    return result;
  }

  /** `*` drops everything. */
  invalidate(imei: string): void {
    const evict = () =>
      imei === "*" ? this.entries.clear() : this.entries.delete(imei);
    evict();
    setTimeout(evict, LATE_EVICT_MS).unref();
  }
}
