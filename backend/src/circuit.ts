/**
 * Minimal circuit breaker per upstream source.
 *
 * Free APIs fail in slow, expensive ways (timeouts / 429). After a few
 * consecutive failures we stop calling a source for a cooldown window and send
 * traffic straight to the next provider, then let a single probe through.
 */
export type BreakerState = 'closed' | 'open' | 'half-open';

export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private state: BreakerState = 'closed';
  private lastError: string | null = null;

  constructor(
    readonly name: string,
    private readonly threshold = 3,
    private readonly cooldownMs = 60_000,
  ) {}

  allow(now = Date.now()): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open' && now - this.openedAt >= this.cooldownMs) {
      this.state = 'half-open';
      return true;
    }
    return false;
  }

  success() {
    this.failures = 0;
    this.state = 'closed';
    this.lastError = null;
  }

  failure(error: unknown) {
    this.failures++;
    this.lastError = error instanceof Error ? error.message : String(error);
    if (this.failures >= this.threshold || this.state === 'half-open') {
      this.state = 'open';
      this.openedAt = Date.now();
    }
  }

  snapshot(now = Date.now()) {
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      retryInMs: this.state === 'open' ? Math.max(0, this.cooldownMs - (now - this.openedAt)) : 0,
      lastError: this.lastError,
    };
  }

  /** Test helper. */
  reset() {
    this.failures = 0;
    this.openedAt = 0;
    this.state = 'closed';
    this.lastError = null;
  }
}

const breakers = new Map<string, CircuitBreaker>();

export function breaker(name: string, threshold = 3, cooldownMs = 60_000): CircuitBreaker {
  const existing = breakers.get(name);
  if (existing) return existing;
  const created = new CircuitBreaker(name, threshold, cooldownMs);
  breakers.set(name, created);
  return created;
}

export function breakerSnapshot() {
  return [...breakers.values()].map((b) => b.snapshot());
}

/** Test helper. */
export function resetBreakers() {
  for (const b of breakers.values()) b.reset();
}
