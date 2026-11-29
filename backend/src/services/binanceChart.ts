import { fetchJson } from '../http.js';
import { cached, TTL } from '../cache.js';
import { config } from '../config.js';
import { BINANCE_PAIRS } from './binanceMap.js';
import { getFxRates } from './fx.js';
import type { Currency } from '../types.js';

/**
 * Binance klines (candles) — free, no key, very generous limits.
 * Used as failover for OHLC/chart when CoinGecko is rate-limited.
 *
 * Binance only lists some coins; we look up the USDT pair from a static map.
 */
export interface BinanceCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Range -> candle size. Keeps the point count chart-friendly (~180-500). */
const INTERVALS: Record<string, { interval: string; limit: number }> = {
  '1': { interval: '5m', limit: 288 },
  '7': { interval: '1h', limit: 168 },
  '30': { interval: '4h', limit: 180 },
  '90': { interval: '12h', limit: 180 },
  '365': { interval: '1d', limit: 365 },
  max: { interval: '1w', limit: 500 },
};

export function binancePairFor(coinId: string): string | null {
  return BINANCE_PAIRS[coinId] ?? null;
}

export function intervalFor(days: string): { interval: string; limit: number } {
  return INTERVALS[days] ?? INTERVALS['7'];
}

export async function getBinanceKlines(
  coinId: string,
  currency: Currency,
  days: string,
): Promise<BinanceCandle[] | null> {
  const pair = binancePairFor(coinId);
  if (!pair) return null;

  const { interval, limit } = intervalFor(days);
  const url = `${config.binance.rest}/api/v3/klines?symbol=${pair}&interval=${interval}&limit=${limit}`;

  const raw = await cached(`bnklines:${pair}:${interval}:${limit}`, TTL.chart, () =>
    fetchJson<Array<[number, string, string, string, string, string, string, ...unknown[]]>>(url),
  );

  if (!Array.isArray(raw) || raw.length === 0) return null;

  const fx = await getFxRates();
  const rate = fx[currency] ?? 1;

  return raw.map((k) => ({
    t: k[0],
    o: Number(k[1]) * rate,
    h: Number(k[2]) * rate,
    l: Number(k[3]) * rate,
    c: Number(k[4]) * rate,
    // Index 5 is base-asset volume (e.g. BTC); index 7 is quote volume (USDT),
    // which is what a currency-labelled volume pane must show.
    v: Number(k[7]) * rate,
  }));
}
