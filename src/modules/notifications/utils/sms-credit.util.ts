/** SMS blocked when the org's monthly SMS credits are exhausted → fallback to push + admin warning. */
export function hasSmsCredits(remaining: number, cost = 1): boolean {
  return remaining >= cost;
}

export function resolveChannelOnSmsExhausted(channels: string[]): string[] {
  return channels.map((c) => (c === 'SMS' ? 'PUSH' : c));
}
