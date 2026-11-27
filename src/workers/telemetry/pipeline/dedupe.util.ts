/**
 * TEL-02 — dedupe on (device_id, recorded_at). A small bounded LRU-ish set is
 * enough: the pipeline only needs to catch retransmits within the same batch
 * window, not the full history (the DB's own unique constraint is the backstop).
 */
export class Deduper {
  private readonly seen = new Set<string>();

  constructor(private readonly maxSize = 10_000) {}

  private key(deviceId: string, recordedAt: string): string {
    return `${deviceId}:${recordedAt}`;
  }

  /** Returns true and remembers the key if this is the first time it's been seen. */
  admit(deviceId: string, recordedAt: string): boolean {
    const key = this.key(deviceId, recordedAt);
    if (this.seen.has(key)) return false;

    if (this.seen.size >= this.maxSize) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    this.seen.add(key);
    return true;
  }

  /** Forgets a key so a retry of the same position is admitted again (used when handling or the insert failed). */
  forget(deviceId: string, recordedAt: string): void {
    this.seen.delete(this.key(deviceId, recordedAt));
  }
}
