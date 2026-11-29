import type { Analytics, ChartRange } from '../types.js';

/**
 * Pure, dependency-free analytics over a price/volume series.
 * All percentages are returned in percent (not fractions) so the UI can format
 * them directly. Volatility/Sharpe are annualised from the median sample gap.
 */
export interface PricePoint {
  t: number;
  price: number;
  volume: number;
}

const round = (n: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

const EMPTY: Omit<Analytics, 'range' | 'points'> = {
  first: 0,
  last: 0,
  changePct: 0,
  high: 0,
  low: 0,
  fromHighPct: 0,
  volatilityPct: 0,
  maxDrawdownPct: 0,
  sharpe: 0,
  avgVolume: 0,
  volumeChangePct: 0,
  bestDayPct: 0,
  worstDayPct: 0,
  samplingHours: 0,
};

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Daily closes (UTC) used for best/worst day stats. */
function dailyCloses(points: PricePoint[]): number[] {
  const byDay = new Map<number, number>();
  for (const p of points) {
    byDay.set(Math.floor(p.t / 86_400_000), p.price);
  }
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([, price]) => price);
}

export function computeAnalytics(points: PricePoint[], range: ChartRange): Analytics {
  const valid = points
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.price) && p.price > 0)
    .sort((a, b) => a.t - b.t);

  if (valid.length < 2) {
    return { ...EMPTY, range, points: valid.length };
  }

  const prices = valid.map((p) => p.price);
  const first = prices[0];
  const last = prices[prices.length - 1];
  const high = Math.max(...prices);
  const low = Math.min(...prices);

  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) returns.push(Math.log(prices[i] / prices[i - 1]));

  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.length > 1
      ? returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1)
      : 0;
  const stdev = Math.sqrt(variance);

  const gaps = valid.slice(1).map((p, i) => p.t - valid[i].t).filter((g) => g > 0);
  const medianGap = median(gaps) || 86_400_000;
  const periodsPerYear = Math.min((365 * 24 * 3600 * 1000) / medianGap, 1_000_000);

  // Max drawdown: worst peak-to-trough decline within the window.
  let peak = prices[0];
  let maxDrawdown = 0;
  for (const price of prices) {
    if (price > peak) peak = price;
    const drawdown = price / peak - 1;
    if (drawdown < maxDrawdown) maxDrawdown = drawdown;
  }

  const closes = dailyCloses(valid);
  const dailyReturns = closes.slice(1).map((p, i) => (p / closes[i] - 1) * 100);

  const volumes = valid.map((p) => p.volume).filter((v) => Number.isFinite(v) && v > 0);
  const avgVolume = volumes.length ? volumes.reduce((a, b) => a + b, 0) / volumes.length : 0;
  const lastVolume = valid[valid.length - 1].volume;

  return {
    range,
    points: valid.length,
    first,
    last,
    changePct: round((last / first - 1) * 100),
    high,
    low,
    fromHighPct: round((last / high - 1) * 100),
    volatilityPct: round(stdev * Math.sqrt(periodsPerYear) * 100),
    maxDrawdownPct: round(maxDrawdown * 100),
    sharpe: round(stdev > 0 ? (mean / stdev) * Math.sqrt(periodsPerYear) : 0),
    avgVolume: round(avgVolume),
    volumeChangePct: round(avgVolume > 0 ? (lastVolume / avgVolume - 1) * 100 : 0),
    bestDayPct: dailyReturns.length ? round(Math.max(...dailyReturns)) : 0,
    worstDayPct: dailyReturns.length ? round(Math.min(...dailyReturns)) : 0,
    samplingHours: round(medianGap / 3_600_000, 3),
  };
}
