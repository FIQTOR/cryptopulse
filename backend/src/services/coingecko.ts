import { config } from '../config.js';
import { cached, TTL } from '../cache.js';
import { fetchJson } from '../http.js';
import { getFxRates } from './fx.js';
import type { ChartRange, Currency, GlobalData, MarketCoin } from '../types.js';

/** Raw CoinGecko access. Orchestration + failover lives in the sibling services. */
function cgBase(): string {
  return config.coingecko.proApiKey ? config.coingecko.proBaseUrl : config.coingecko.baseUrl;
}

export interface CoinDetail {
  id: string;
  symbol: string;
  name: string;
  image: { large: string; small: string };
  description: { en: string };
  market_data: {
    current_price: Record<string, number>;
    market_cap: Record<string, number>;
    total_volume: Record<string, number>;
    high_24h: Record<string, number>;
    low_24h: Record<string, number>;
    ath: Record<string, number>;
    price_change_percentage_24h: number;
    price_change_percentage_7d: number;
    price_change_percentage_30d: number;
    circulating_supply: number;
    total_supply: number | null;
    max_supply: number | null;
  };
  links: { homepage: string[]; blockchain_site: string[] };
  market_cap_rank?: number | null;
}

export function getCoin(id: string): Promise<CoinDetail> {
  const url =
    `${cgBase()}/coins/${encodeURIComponent(id)}` +
    '?localization=false&tickers=false&community_data=false&developer_data=false';
  return cached(`coin:${id}`, TTL.coin, () => fetchJson<CoinDetail>(url));
}

export interface SearchResult {
  coins: Array<{ id: string; name: string; symbol: string; thumb: string; market_cap_rank: number }>;
}

export function search(q: string): Promise<SearchResult> {
  const url = `${cgBase()}/search?query=${encodeURIComponent(q)}`;
  return cached(`search:${q.toLowerCase()}`, 300, () => fetchJson<SearchResult>(url));
}

export async function getChart(
  id: string,
  currency: Currency = 'usd',
  days: ChartRange = '7',
): Promise<Array<{ t: number; price: number; volume: number }>> {
  const url = `${cgBase()}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=${currency}&days=${days}`;
  const raw = await cached(`chart:${id}:${currency}:${days}`, TTL.chart, () =>
    fetchJson<{ prices: [number, number][]; total_volumes: [number, number][] }>(url),
  );
  const prices = Array.isArray(raw?.prices) ? raw.prices : [];
  const volumes = new Map<number, number>(raw?.total_volumes ?? []);
  return prices
    .filter(([t, p]) => Number.isFinite(t) && Number.isFinite(p) && p > 0)
    .map(([t, price]) => ({ t, price, volume: volumes.get(t) ?? 0 }));
}

/**
 * OHLC candles for candlestick charts.
 * CoinGecko's /ohlc returns [t, o, h, l, c]; we enrich with volume from
 * /market_chart so candlestick + volume pane can share one series.
 */
export async function getOhlc(
  id: string,
  currency: Currency = 'usd',
  days: ChartRange = '7',
): Promise<Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>> {
  const ohlcUrl = `${cgBase()}/coins/${encodeURIComponent(id)}/ohlc?vs_currency=${currency}&days=${days}`;
  const chartUrl = `${cgBase()}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=${currency}&days=${days}`;

  const [ohlc, chart] = await Promise.all([
    cached(`ohlc:${id}:${currency}:${days}`, TTL.chart, () =>
      fetchJson<Array<[number, number, number, number, number]>>(ohlcUrl),
    ),
    cached(`chart:${id}:${currency}:${days}`, TTL.chart, () =>
      fetchJson<{ total_volumes: [number, number][] }>(chartUrl),
    ),
  ]);

  if (!Array.isArray(ohlc) || ohlc.length === 0) throw new Error('coingecko: empty ohlc');
  const volumes = chart?.total_volumes ?? [];

  return ohlc
    .filter((row) => Array.isArray(row) && row.length >= 5)
    .map(([t, o, h, l, c]) => {
      const exact = volumes.find((v) => v[0] === t);
      return { t, o, h, l, c, v: exact?.[1] ?? 0 };
    });
}

export function getMarketsByIds(
  ids: string[],
  currency: Currency = 'usd',
): Promise<MarketCoin[]> {
  const key = `markets:ids:${currency}:${ids.join(',')}`;
  const url =
    `${cgBase()}/coins/markets?vs_currency=${currency}` +
    `&ids=${ids.join(',')}&per_page=${Math.max(ids.length, 1)}&page=1` +
    '&sparkline=false&order=market_cap_desc';
  return cached(key, TTL.prices, async () => {
    const data = await fetchJson<MarketCoin[]>(url);
    if (!Array.isArray(data) || data.length === 0) throw new Error('coingecko: empty ids response');
    return data;
  });
}

export async function getGlobal(currency: Currency = 'usd'): Promise<GlobalData> {
  const key = `global:${currency}`;
  return cached(key, TTL.prices, async () => {
    const raw = await fetchJson<{
      data: {
        total_market_cap: Record<string, number>;
        total_volume: Record<string, number>;
        market_cap_percentage: Record<string, number>;
        market_cap_change_percentage_24h_usd: number;
        active_cryptocurrencies: number;
      };
    }>(`${cgBase()}/global`);

    const d = raw.data;
    const fx = await getFxRates();
    const rate = fx[currency] ?? 1;
    return {
      totalMarketCap: (d.total_market_cap?.usd ?? 0) * rate,
      totalVolume: (d.total_volume?.usd ?? 0) * rate,
      btcDominance: d.market_cap_percentage?.btc ?? 0,
      ethDominance: d.market_cap_percentage?.eth ?? 0,
      marketCapChange24h: d.market_cap_change_percentage_24h_usd ?? 0,
      activeCryptocurrencies: d.active_cryptocurrencies ?? 0,
      currency,
    } satisfies GlobalData;
  });
}
