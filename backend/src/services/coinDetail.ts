import { cached, TTL } from '../cache.js';
import { breaker } from '../circuit.js';
import { ApiError, fetchJson } from '../http.js';
import { log } from '../log.js';
import * as cg from './coingecko.js';
import { getFxRates } from './fx.js';
import type { Sourced } from '../types.js';

const PAPRIKA = 'https://api.coinpaprika.com/v1';

interface PaprikaCoin {
  id: string;
  symbol: string;
  name: string;
  description: string;
  logo: string;
  rank: number;
  quotes: {
    USD: {
      price: number;
      market_cap: number;
      volume_24h: number;
      ath_price: number;
      percent_change_24h: number;
      percent_change_7d: number;
      percent_change_30d: number;
    };
  };
  total_supply: number | null;
  max_supply: number | null;
  started_at: string | null;
}

interface PaprikaOhlcv {
  time_open: string;
  high: number;
  low: number;
  close: number;
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Coin detail with failover: CoinGecko -> CoinPaprika (reshaped to match).
 * An upstream 404 is propagated as a real 404 instead of being masked by the
 * fallback chain.
 */
export async function getCoinWithFallback(id: string): Promise<Sourced<cg.CoinDetail>> {
  try {
    const data = await cg.getCoin(id);
    breaker('coin:coingecko').success();
    return { data, source: 'coingecko' };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      throw new ApiError(404, `Koin "${id}" tidak ditemukan`, 'coin_not_found');
    }
    breaker('coin:coingecko').failure(err);
    log.warn('coin source failed, trying CoinPaprika', {
      id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    return { data: await getCoinFromPaprika(id), source: 'coinpaprika' };
  } catch (err) {
    throw new ApiError(
      503,
      `Detail koin "${id}" sedang tidak tersedia. Coba lagi sebentar.`,
      'coin_unavailable',
    );
  }
}

async function getCoinFromPaprika(id: string): Promise<cg.CoinDetail> {
  const fx = await getFxRates();

  const [raw, ohlcv] = await Promise.all([
    cached(`paprika:coin:${id}`, TTL.coin, () =>
      fetchJson<PaprikaCoin>(`${PAPRIKA}/coins/${id}`),
    ),
    cached(`paprika:ohlcv:${id}`, TTL.prices, () =>
      fetchJson<PaprikaOhlcv[]>(`${PAPRIKA}/coins/${id}/ohlcv/today`).catch(() => []),
    ),
  ]);

  const q = raw.quotes?.USD;
  if (!q) throw new Error('coinpaprika: missing USD quote');

  const mk = (v: number) => ({ usd: v, idr: v * fx.idr, eur: v * fx.eur });

  const todays = Array.isArray(ohlcv) ? ohlcv : [];
  const highs = todays.map((o) => num(o.high)).filter((n) => n > 0);
  const lows = todays.map((o) => num(o.low)).filter((n) => n > 0);
  const high24 = highs.length ? Math.max(...highs) : num(q.price);
  const low24 = lows.length ? Math.min(...lows) : num(q.price);

  // CoinPaprika has no circulating supply field; derive it from mcap / price.
  const circulating =
    num(q.price) > 0 ? num(q.market_cap) / num(q.price) : num(raw.total_supply);

  return {
    id: raw.id,
    symbol: raw.symbol.toLowerCase(),
    name: raw.name,
    image: { large: raw.logo, small: raw.logo },
    description: { en: raw.description ?? '' },
    market_data: {
      current_price: mk(num(q.price)),
      market_cap: mk(num(q.market_cap)),
      total_volume: mk(num(q.volume_24h)),
      high_24h: mk(high24),
      low_24h: mk(low24),
      ath: mk(num(q.ath_price)),
      price_change_percentage_24h: num(q.percent_change_24h),
      price_change_percentage_7d: num(q.percent_change_7d),
      price_change_percentage_30d: num(q.percent_change_30d),
      circulating_supply: circulating,
      total_supply: raw.total_supply,
      max_supply: raw.max_supply,
    },
    links: { homepage: [], blockchain_site: [] },
    market_cap_rank: raw.rank ?? null,
  };
}
