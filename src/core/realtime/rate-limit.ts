/** At most `max` events in any `windowMs`, counted per limiter (one per socket). */
export class RateLimiter {
  private readonly stamps: number[] = [];

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  allow(now = Date.now()): boolean {
    while (this.stamps.length > 0 && now - this.stamps[0] >= this.windowMs) {
      this.stamps.shift();
    }
    if (this.stamps.length >= this.max) return false;
    this.stamps.push(now);
    return true;
  }
}
