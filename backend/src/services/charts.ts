import * as cg from './coingecko.js';
import { getBinanceKlines } from './binanceChart.js';
import { breaker } from '../circuit.js';
import { ApiError } from '../http.js';
import { log } from '../log.js';
import type { ChartRange, Currency, Sourced } from '../types.js';

/**
 * Chart orchestration with failover:
 *   line/area -> CoinGecko market_chart -> Binance klines (converted)
 *   candle    -> CoinGecko ohlc         -> Binance klines
 */
export async function getChartWithFallback(
  coinId: string,
  currency: Currency,
  days: ChartRange,
): Promise<Sourced<Array<{ t: number; price: number; volume: number }>>> {
  try {
    const data = await cg.getChart(coinId, currency, days);
    if (data.length < 2) throw new Error('coingecko: empty chart');
    breaker('chart:coingecko').success();
    return { data, source: 'coingecko' };
  } catch (err) {
    breaker('chart:coingecko').failure(err);
    log.warn('chart source failed, trying Binance', {
      coinId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const klines = await getBinanceKlines(coinId, currency, days);
  if (klines?.length) {
    return {
      data: klines.map((k) => ({ t: k.t, price: k.c, volume: k.v })),
      source: 'binance',
    };
  }

  throw new ApiError(
    503,
    'Grafik untuk koin ini sedang tidak tersedia. Coba lagi sebentar.',
    'chart_unavailable',
  );
}

export async function getOhlcWithFallback(
  coinId: string,
  currency: Currency,
  days: ChartRange,
): Promise<Sourced<Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>>> {
  try {
    const data = await cg.getOhlc(coinId, currency, days);
    if (data.length === 0) throw new Error('coingecko: empty ohlc');
    breaker('ohlc:coingecko').success();
    return { data, source: 'coingecko' };
  } catch (err) {
    breaker('ohlc:coingecko').failure(err);
    log.warn('ohlc source failed, trying Binance', {
      coinId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const klines = await getBinanceKlines(coinId, currency, days);
  if (klines?.length) return { data: klines, source: 'binance' };

  throw new ApiError(
    503,
    'Candlestick untuk koin ini sedang tidak tersedia. Coba lagi sebentar.',
    'ohlc_unavailable',
  );
}
