import { cached, TTL } from '../cache.js';
import { breaker } from '../circuit.js';
import { ApiError, fetchJson } from '../http.js';
import { log } from '../log.js';
import { getFxRates } from './fx.js';
import { config } from '../config.js';
import type { Currency, MarketCoin, Sourced } from '../types.js';

/**
 * Multi-source market data with automatic failover.
 *
 * Sources (all free, keyless):
 *   1. CoinGecko   — richest data (sparkline, 7d change, rank)
 *   2. CoinPaprika — free, no key
 *   3. CoinLore    — free, no key (ids match CoinGecko slugs)
 *
 * Every successful provider is recorded in `source`; the route exposes it via
 * the `X-Data-Source` header instead of a mutable global.
 */
const PAPRIKA = 'https://api.coinpaprika.com/v1';
const COINLORE = 'https://api.coinlore.net/api';

interface PaprikaTicker {
  id: string;
  rank: number;
  symbol: string;
  name: string;
  quotes: {
    USD: {
      price: number;
      market_cap: number;
      volume_24h: number;
      percent_change_24h: number;
      percent_change_7d?: number;
    };
  };
}

interface CoinLoreTicker {
  id: string;
  nameid: string;
  symbol: string;
  name: string;
  rank: number;
  price_usd: string;
  percent_change_24h: string;
  percent_change_7d: string;
  market_cap_usd: string;
  volume24: number;
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nullable(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizePaprika(raw: PaprikaTicker[], rate: number): MarketCoin[] {
  return raw
    .filter((c) => c?.quotes?.USD)
    .map((c) => {
      const q = c.quotes.USD;
      return {
        id: c.id,
        symbol: c.symbol.toLowerCase(),
        name: c.name,
        image: `https://static.coinpaprika.com/coin/${c.id}/logo.png`,
        current_price: num(q.price) * rate,
        market_cap: num(q.market_cap) * rate,
        market_cap_rank: num(c.rank),
        total_volume: num(q.volume_24h) * rate,
        price_change_percentage_24h: nullable(q.percent_change_24h),
        price_change_percentage_1h_in_currency: null,
        price_change_percentage_24h_in_currency: nullable(q.percent_change_24h),
        price_change_percentage_7d_in_currency: nullable(q.percent_change_7d),
        price_change_percentage_30d_in_currency: null,
        circulating_supply: null,
      } satisfies MarketCoin;
    });
}

export function normalizeCoinLore(raw: CoinLoreTicker[], rate: number): MarketCoin[] {
  return raw.map((c) => ({
    // CoinLore exposes the CoinGecko-compatible slug as `nameid`.
    id: c.nameid,
    symbol: c.symbol.toLowerCase(),
    name: c.name,
    // CoinLore icons are unreliable; the UI renders a letter avatar instead.
    image: '',
    current_price: num(c.price_usd) * rate,
    market_cap: num(c.market_cap_usd) * rate,
    market_cap_rank: num(c.rank),
    total_volume: num(c.volume24) * rate,
    price_change_percentage_24h: nullable(c.percent_change_24h),
    price_change_percentage_1h_in_currency: null,
    price_change_percentage_24h_in_currency: nullable(c.percent_change_24h),
    price_change_percentage_7d_in_currency: nullable(c.percent_change_7d),
    price_change_percentage_30d_in_currency: null,
    circulating_supply: null,
  }));
}

async function marketsFromCoinGecko(
  cur: Currency,
  perPage: number,
  page: number,
  ids?: string[],
): Promise<MarketCoin[]> {
  const url =
    `${config.coingecko.baseUrl}/coins/markets?vs_currency=${cur}` +
    `&order=market_cap_desc&per_page=${perPage}&page=${page}` +
    `&sparkline=${ids ? 'false' : 'true'}&price_change_percentage=1h,24h,7d,30d` +
    (ids?.length ? `&ids=${ids.join(',')}` : '');
  const data = await fetchJson<MarketCoin[]>(url);
  if (!Array.isArray(data) || data.length === 0) throw new Error('coingecko: empty response');
  return data.map((c) => ({
    ...c,
    price_change_percentage_24h: nullable(c.price_change_percentage_24h),
    price_change_percentage_1h_in_currency: nullable(c.price_change_percentage_1h_in_currency),
    price_change_percentage_24h_in_currency: nullable(c.price_change_percentage_24h_in_currency),
    price_change_percentage_7d_in_currency: nullable(c.price_change_percentage_7d_in_currency),
    price_change_percentage_30d_in_currency: nullable(c.price_change_percentage_30d_in_currency),
    circulating_supply: nullable(c.circulating_supply),
  }));
}

async function marketsFromPaprika(
  cur: Currency,
  perPage: number,
  page: number,
): Promise<MarketCoin[]> {
  const fx = await getFxRates();
  const rate = fx[cur] ?? 1;
  // CoinPaprika has no offset param; over-fetch and slice for deep pages.
  const limit = Math.min(Math.max(perPage * page, perPage), 250);
  const raw = await fetchJson<PaprikaTicker[]>(`${PAPRIKA}/tickers?limit=${limit}`);
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('coinpaprika: empty response');
  return normalizePaprika(raw, rate).slice((page - 1) * perPage, page * perPage);
}

async function fetchCoinLorePage(start: number, limit: number): Promise<CoinLoreTicker[]> {
  const raw = await fetchJson<{ data: CoinLoreTicker[] }>(
    `${COINLORE}/tickers/?start=${start}&limit=${limit}`,
  );
  if (!Array.isArray(raw?.data)) throw new Error('coinlore: unexpected payload');
  return raw.data;
}

async function marketsFromCoinLore(
  cur: Currency,
  perPage: number,
  page: number,
  ids?: string[],
): Promise<MarketCoin[]> {
  const fx = await getFxRates();
  const rate = fx[cur] ?? 1;

  if (ids?.length) {
    const wanted = new Map(ids.map((id, i) => [id, i]));
    const found = new Map<string, CoinLoreTicker>();
    for (let start = 0; start < 300 && found.size < ids.length; start += 100) {
      const rows = await fetchCoinLorePage(start, 100);
      for (const row of rows) {
        if (wanted.has(row.nameid)) found.set(row.nameid, row);
      }
    }
    const ordered = [...found.values()].sort(
      (a, b) => (wanted.get(a.nameid) ?? 0) - (wanted.get(b.nameid) ?? 0),
    );
    return normalizeCoinLore(ordered, rate);
  }

  const limit = Math.min(perPage, 100);
  const rows = await fetchCoinLorePage((page - 1) * limit, limit);
  if (rows.length === 0) throw new Error('coinlore: empty response');
  return normalizeCoinLore(rows, rate);
}

export async function getMarkets(
  cur: Currency,
  perPage = 100,
  page = 1,
  ids?: string[],
): Promise<Sourced<MarketCoin[]>> {
  const key = `markets:${cur}:${perPage}:${page}:${ids?.join(',') ?? 'top'}`;
  return cached(key, TTL.prices, async () => {
    // CoinPaprika uses its own ids, so it cannot serve an `ids` lookup.
    const providers: Array<[string, () => Promise<MarketCoin[]>]> = ids?.length
      ? [
          ['coingecko', () => marketsFromCoinGecko(cur, perPage, page, ids)],
          ['coinlore', () => marketsFromCoinLore(cur, perPage, page, ids)],
        ]
      : [
          ['coingecko', () => marketsFromCoinGecko(cur, perPage, page, ids)],
          ['coinpaprika', () => marketsFromPaprika(cur, perPage, page)],
          ['coinlore', () => marketsFromCoinLore(cur, perPage, page, ids)],
        ];

    for (const [name, fn] of providers) {
      const b = breaker(`markets:${name}`);
      if (!b.allow()) {
        log.debug('markets source skipped (circuit open)', { source: name });
        continue;
      }
      const started = Date.now();
      try {
        const data = await fn();
        if (!data.length) throw new Error(`${name}: empty result`);
        b.success();
        log.debug('markets source ok', {
          source: name,
          ms: Date.now() - started,
          coins: data.length,
        });
        return { data, source: name };
      } catch (err) {
        b.failure(err);
        log.warn('markets source failed', {
          source: name,
          ms: Date.now() - started,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    throw new ApiError(
      503,
      'Semua sumber data pasar sedang tidak tersedia. Coba lagi sebentar.',
      'markets_unavailable',
    );
  });
}
