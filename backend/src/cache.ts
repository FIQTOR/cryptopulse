import NodeCache from 'node-cache';
import { config } from './config.js';

/**
 * Small in-memory cache. Uses stdTTL per namespace so we honor the
 * recommended TTLs without over-calling the free APIs.
 */
export const cache = new NodeCache({ useClones: false, checkperiod: 60 });

export const TTL = {
  prices: config.cache.pricesTtl,
  coin: config.cache.coinTtl,
  chart: config.cache.chartTtl,
  news: config.cache.newsTtl,
  analysis: config.cache.analysisTtl,
  ai: config.ai.ttl,
} as const;

const inflight = new Map<string, Promise<unknown>>();

const stats = { hits: 0, misses: 0, deduped: 0 };

/**
 * Cache-aside helper with in-flight de-duplication.
 *
 * Without the in-flight map, N simultaneous cold requests would all call the
 * upstream at once — exactly what rate-limited free APIs punish. Concurrent
 * callers now share one promise, and only the leader writes to the cache.
 */
export async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get<T>(key);
  if (hit !== undefined) {
    stats.hits++;
    return hit;
  }

  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) {
    stats.deduped++;
    return running;
  }

  stats.misses++;
  const promise = (async () => {
    try {
      const value = await fn();
      cache.set(key, value, ttl);
      return value;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

export function cacheStats() {
  const nodeStats = cache.getStats();
  return {
    keys: cache.keys().length,
    hits: stats.hits,
    misses: stats.misses,
    deduped: stats.deduped,
    nodeHits: nodeStats.hits,
    nodeMisses: nodeStats.misses,
    inflight: inflight.size,
  };
}

/** Test/ops helper: drop everything cached and any pending de-dupe entries. */
export function flushCache() {
  cache.flushAll();
  inflight.clear();
  stats.hits = 0;
  stats.misses = 0;
  stats.deduped = 0;
}
