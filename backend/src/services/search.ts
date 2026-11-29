import { cached } from '../cache.js';
import { breaker } from '../circuit.js';
import { fetchJson } from '../http.js';
import { log } from '../log.js';
import * as cg from './coingecko.js';
import type { Sourced } from '../types.js';

export interface SearchCoin {
  id: string;
  name: string;
  symbol: string;
  thumb: string;
  market_cap_rank: number;
}

export interface SearchPayload {
  coins: SearchCoin[];
}

/**
 * Coin search with failover:
 *   CoinGecko /search -> CoinLore ticker list filtered locally.
 * CoinLore's `nameid` matches CoinGecko slugs, so deep links keep working.
 */
export async function searchCoins(q: string): Promise<Sourced<SearchPayload>> {
  const query = q.trim().toLowerCase();
  if (!query) return { data: { coins: [] }, source: 'none' };

  try {
    const data = await cg.search(query);
    if (!Array.isArray(data?.coins)) throw new Error('coingecko: unexpected search payload');
    breaker('search:coingecko').success();
    return { data, source: 'coingecko' };
  } catch (err) {
    breaker('search:coingecko').failure(err);
    log.warn('search source failed, using CoinLore', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const coins = await cached('search:coinlore:list', 300, async () => {
    const rows: Array<{ nameid: string; name: string; symbol: string; rank: number }> = [];
    for (let start = 0; start < 300; start += 100) {
      const page = await fetchJson<{ data: typeof rows }>(
        `https://api.coinlore.net/api/tickers/?start=${start}&limit=100`,
      );
      rows.push(...(page.data ?? []));
    }
    return rows;
  });

  const matches = coins
    .filter(
      (c) =>
        c.nameid.includes(query) ||
        c.name.toLowerCase().includes(query) ||
        c.symbol.toLowerCase() === query,
    )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 12)
    .map((c) => ({
      id: c.nameid,
      name: c.name,
      symbol: c.symbol,
      thumb: '',
      market_cap_rank: c.rank,
    }));

  return { data: { coins: matches }, source: 'coinlore' };
}
