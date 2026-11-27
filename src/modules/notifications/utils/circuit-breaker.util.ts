/** NOT-04 — open the circuit after consecutive failures, then cool down. */
export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly threshold = 3,
    private readonly coolMs = 30_000,
  ) {}

  get isOpen() {
    if (this.failures < this.threshold) return false;
    if (Date.now() - this.openedAt >= this.coolMs) {
      this.failures = 0;
      return false;
    }
    return true;
  }

  succeed() {
    this.failures = 0;
  }

  fail() {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openedAt = Date.now();
  }
}
