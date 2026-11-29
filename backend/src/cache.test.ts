import { beforeEach, describe, expect, it } from 'vitest';
import { cacheStats, cached, flushCache } from './cache.js';

describe('cache helper', () => {
  beforeEach(() => {
    flushCache();
  });

  it('caches the result of the factory function', async () => {
    let calls = 0;
    const fn = async () => {
      calls++;
      return { value: 42 };
    };
    const a = await cached('t1', 60, fn);
    const b = await cached('t1', 60, fn);
    expect(a).toEqual({ value: 42 });
    expect(b).toEqual({ value: 42 });
    expect(calls).toBe(1);
  });

  it('de-duplicates concurrent misses (no cache stampede)', async () => {
    let calls = 0;
    const fn = async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { value: calls };
    };

    const results = await Promise.all([
      cached('stampede', 60, fn),
      cached('stampede', 60, fn),
      cached('stampede', 60, fn),
    ]);

    expect(calls).toBe(1);
    expect(results).toEqual([{ value: 1 }, { value: 1 }, { value: 1 }]);
    expect(cacheStats().deduped).toBe(2);
  });

  it('does not cache failures and clears the in-flight entry', async () => {
    let calls = 0;
    const flaky = async () => {
      calls++;
      if (calls === 1) throw new Error('first call fails');
      return 'ok';
    };

    await expect(cached('flaky', 60, flaky)).rejects.toThrow('first call fails');
    expect(await cached('flaky', 60, flaky)).toBe('ok');
    expect(calls).toBe(2);
    expect(cacheStats().inflight).toBe(0);
  });
});
