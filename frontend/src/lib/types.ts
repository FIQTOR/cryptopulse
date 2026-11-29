export type Currency = 'usd' | 'idr' | 'eur';
export type ChartRange = '1' | '7' | '30' | '90' | '365' | 'max';
export type ChartType = 'area' | 'line' | 'candle' | 'bar';
/** Simple hides expert controls and secondary data; advanced shows everything. */
export type Mode = 'simple' | 'advanced';
export type Language = 'id' | 'en';
export type AlertDirection = 'above' | 'below';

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

export interface FxRates {
  usd: number;
  idr: number;
  eur: number;
  fetchedAt: number;
  source: string;
}

export interface GlobalData {
  totalMarketCap: number;
  totalVolume: number;
  btcDominance: number;
  ethDominance: number;
  marketCapChange24h: number;
  activeCryptocurrencies: number;
  currency: Currency;
}

export interface FearGreed {
  value: number;
  classification: string;
  timestamp: number;
}

export type NewsSentimentLabel = 'bullish' | 'bearish' | 'neutral';

export interface NewsSentiment {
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
  sentiment?: NewsSentiment;
  coins?: string[];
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
  market_cap_rank?: number | null;
}

/** Server-computed risk/return metrics over a chart window. */
export interface Analytics {
  range: ChartRange;
  points: number;
  first: number;
  last: number;
  changePct: number;
  high: number;
  low: number;
  fromHighPct: number;
  volatilityPct: number;
  maxDrawdownPct: number;
  sharpe: number;
  avgVolume: number;
  volumeChangePct: number;
  bestDayPct: number;
  worstDayPct: number;
  samplingHours: number;
}

export interface AiStatus {
  enabled: boolean;
  model: string;
  reason: string | null;
  language: 'id' | 'en';
}

export interface AiResult {
  text: string;
  model: string;
  generatedAt: number;
}

export interface LiveTick {
  symbol: string;
  price: number;
  changePercent: number;
  volume: number;
  ts: number;
}

export type OrderSide = 'buy' | 'sell';

export interface DepthLevel {
  price: number;
  qty: number;
}

export interface OrderBookSnapshot {
  stream: 'depth';
  symbol: string;
  bids: [number, number][];
  asks: [number, number][];
  ts: number;
}

export interface TradeTick {
  stream: 'trade';
  symbol: string;
  price: number;
  qty: number;
  side: OrderSide;
  ts: number;
  id: number;
}

export interface Holding {
  coinId: string;
  symbol: string;
  name: string;
  image?: string;
  amount: number;
  /** Cost per unit, always stored in USD so switching currency is lossless. */
  buyPrice: number;
  /** Currency the user typed the cost in (display/metadata only). */
  currency?: Currency;
}

export interface Transaction {
  id: string;
  coinId: string;
  symbol: string;
  name: string;
  type: 'buy' | 'sell';
  amount: number;
  /** Always USD. */
  priceUsd: number;
  feeUsd: number;
  at: number;
}

export interface PriceAlert {
  id: string;
  coinId: string;
  symbol: string;
  name: string;
  target: number;
  /** Currency the target is expressed in. Legacy alerts default to USD. */
  currency?: Currency;
  direction: 'above' | 'below';
  triggered: boolean;
  createdAt: number;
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

/** Alerts persisted server-side so they can fire while the browser is closed. */
export interface ServerAlert {
  id: string;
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

export interface AlertChannels {
  telegram: boolean;
  webhook: boolean;
  push: boolean;
  any: boolean;
  checkMs: number;
  cooldownMs: number;
  maxPerDevice: number;
  pushPublicKey: string | null;
}

export interface PushKey {
  enabled: boolean;
  publicKey: string | null;
}

export interface SyncSnapshot {
  code: string;
  payload: unknown;
  version: number;
  updatedAt: number;
}

export interface SystemStatus {
  ok: boolean;
  version: string;
  uptime: number;
  cache: Record<string, number>;
  sources: Array<{
    name: string;
    state: string;
    failures: number;
    retryInMs: number;
    lastError: string | null;
  }>;
  ai: AiStatus;
  alerts: {
    total: number;
    active: number;
    devices: number;
    channels: { telegram: boolean; webhook: boolean; push: boolean; any: boolean };
  };
  static?: boolean;
}
