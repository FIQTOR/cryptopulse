/**
 * Shared API types. These mirror the CoinGecko-shaped contract the frontend
 * consumes (`frontend/src/lib/types.ts`), so keep both files in sync.
 */

export type Currency = 'usd' | 'idr' | 'eur';
export type ChartRange = '1' | '7' | '30' | '90' | '365' | 'max';
export type ChartType = 'line' | 'candle';

/** Coins that could not be priced in the requested currency are returned as null. */
export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number;
  market_cap_rank: number;
  total_volume: number;
  price_change_percentage_24h: number | null;
  price_change_percentage_1h_in_currency?: number | null;
  price_change_percentage_24h_in_currency?: number | null;
  price_change_percentage_7d_in_currency?: number | null;
  price_change_percentage_30d_in_currency?: number | null;
  circulating_supply?: number | null;
  total_supply?: number | null;
  sparkline_in_7d?: { price: number[] };
  /** Where this row came from — useful for the "data source" badge in the UI. */
  source?: string;
}

export interface GlobalData {
  totalMarketCap: number;
  totalVolume: number;
  btcDominance: number;
  ethDominance: number;
  marketCapChange24h: number;
  activeCryptocurrencies: number;
  /** Currency the numbers above are expressed in. */
  currency: Currency;
}

export type NewsSentimentLabel = 'bullish' | 'bearish' | 'neutral';

export interface NewsSentiment {
  /** -1 (very bearish) … +1 (very bullish). */
  score: number;
  label: NewsSentimentLabel;
  positive: number;
  negative: number;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  imageUrl: string | null;
  publishedAt: number;
  body: string;
  /** Lexicon sentiment (free, offline; not an LLM call). */
  sentiment?: NewsSentiment;
  /** CoinGecko ids mentioned in the headline/body. */
  coins?: string[];
}

export interface ChartPoint {
  t: number;
  price: number;
  volume: number;
}

export interface OhlcCandle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface Analytics {
  range: ChartRange;
  points: number;
  first: number;
  last: number;
  changePct: number;
  high: number;
  low: number;
  fromHighPct: number;
  /** Annualised standard deviation of log returns, in percent. */
  volatilityPct: number;
  maxDrawdownPct: number;
  /** Annualised Sharpe ratio with a 0% risk-free rate. */
  sharpe: number;
  avgVolume: number;
  volumeChangePct: number;
  bestDayPct: number;
  worstDayPct: number;
  /** Median sample spacing in hours (used to annualise volatility). */
  samplingHours: number;
}

/** A payload plus the upstream that actually served it. */
export interface Sourced<T> {
  data: T;
  source: string;
}

export interface DerivativeExchange {
  market: string;
  symbol: string;
  fundingRatePct: number | null;
  basisPct: number | null;
  openInterestUsd: number;
  volume24hUsd: number;
  price: number;
}

export interface LiquidationBand {
  leverage: number;
  longPrice: number;
  shortPrice: number;
  longUsd: number;
  shortUsd: number;
}

export interface Derivatives {
  id: string;
  symbol: string;
  pair: string | null;
  supported: boolean;
  reason: string | null;
  markPrice: number;
  indexPrice: number;
  basisPct: number;
  /** Percent per funding interval (e.g. 0.01 means 0.01%). */
  fundingRatePct: number | null;
  nextFundingAt: number | null;
  openInterestUsd: number | null;
  openInterestChangePct: number | null;
  volume24hUsd: number | null;
  longShortRatio: number | null;
  exchanges: number;
  topExchanges: DerivativeExchange[];
  fundingHistory: Array<{ t: number; ratePct: number }>;
  oiHistory: Array<{ t: number; oiUsd: number }>;
  liquidationBands: LiquidationBand[];
  source: string;
  asOf: number;
  notes: string[];
}

export interface ComparePoint {
  t: number;
  /** Indexed to 100 at the first common bucket. */
  value: number;
}

export interface CompareSeries {
  id: string;
  symbol: string;
  name: string;
  points: ComparePoint[];
}

export interface CompareMetric {
  id: string;
  symbol: string;
  name: string;
  returnPct: number;
  volatilityPct: number;
  maxDrawdownPct: number;
  betaVsBtc: number | null;
  correlationVsBtc: number | null;
}

export interface CompareResult {
  range: ChartRange;
  series: CompareSeries[];
  metrics: CompareMetric[];
  correlation: { ids: string[]; matrix: number[][] };
  source: string;
  asOf: number;
}

export interface MarketContext {
  currency: Currency;
  altseasonIndex: number;
  altseasonLabel: string;
  btcReturn30d: number | null;
  altReturn30d: number | null;
  btcDominance: number;
  dominanceChange30d: number | null;
  btcVolatility30d: number;
  totalMarketCap: number;
  totalMarketCapHistory: Array<{ t: number; value: number }>;
  btcDominanceHistory: Array<{ t: number; value: number }>;
  breadth30d: { up: number; total: number };
  topOutperformers: Array<{ id: string; symbol: string; name: string; change30d: number }>;
  source: string;
  asOf: number;
  notes: string[];
}

export interface OnchainPoint {
  t: number;
  v: number;
}

export interface OnchainMetric {
  key: string;
  label: string;
  unit: string;
  latest: number;
  changePct: number | null;
  series: OnchainPoint[];
}

export interface OnchainResult {
  id: string;
  supported: boolean;
  kind: 'bitcoin' | 'protocol' | 'stablecoin' | 'chain' | 'none';
  source: string;
  asOf: number;
  metrics: OnchainMetric[];
  reason: string | null;
  notes: string[];
}

export interface OnchainGlobal {
  defiTvlUsd: number;
  defiTvlHistory: Array<{ t: number; v: number }>;
  stablecoinUsd: number;
  stablecoinHistory: Array<{ t: number; v: number }>;
  chains: number;
  source: string;
  asOf: number;
}

export type AlertDirection = 'above' | 'below';

/** Alerts persisted server-side so they can fire while the browser is closed. */
export interface ServerAlert {
  id: string;
  /** Only present on server responses; used to scope push subscriptions. */
  device?: string;
  coinId: string;
  symbol: string;
  name: string;
  direction: AlertDirection;
  targetUsd: number;
  currency: Currency;
  createdAt: number;
  armed: boolean;
  lastTriggeredAt: number | null;
  lastPriceUsd: number | null;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  device: string;
  p256dh: string;
  auth: string;
  createdAt: number;
}

export interface SyncSnapshot {
  code: string;
  payload: unknown;
  version: number;
  updatedAt: number;
}
