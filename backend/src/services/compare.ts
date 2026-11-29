import { cached } from '../cache.js';
import { getChartWithFallback } from './charts.js';
import { getMarkets } from './markets.js';
import type {
  ChartRange,
  CompareMetric,
  ComparePoint,
  CompareResult,
  CompareSeries,
} from '../types.js';

/**
 * Multi-coin comparison: normalized performance, correlation matrix, beta vs
 * BTC and risk metrics. Everything is computed from free chart data and cached;
 * no new upstream dependency.
 */

const round = (n: number, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** One close per time bucket (last observation wins). */
export function bucketCloses(
  points: Array<{ t: number; price: number }>,
  bucketMs: number,
): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of points) {
    if (!Number.isFinite(p.t) || !Number.isFinite(p.price) || p.price <= 0) continue;
    out.set(Math.floor(p.t / bucketMs) * bucketMs, p.price);
  }
  return out;
}

/** Intersect buckets across all series so returns are computed on the same grid. */
export function alignBuckets(maps: Map<number, number>[]): number[] {
  if (maps.length === 0) return [];
  const [first, ...rest] = maps;
  const shared: number[] = [];
  for (const t of first.keys()) {
    if (rest.every((m) => m.has(t))) shared.push(t);
  }
  return shared.sort((a, b) => a - b);
}

export function logReturns(values: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] > 0 && values[i] > 0) out.push(Math.log(values[i] / values[i - 1]));
  }
  return out;
}

export function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const sliceA = a.slice(0, n);
  const sliceB = b.slice(0, n);
  const meanA = sliceA.reduce((s, v) => s + v, 0) / n;
  const meanB = sliceB.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = sliceA[i] - meanA;
    const db = sliceB[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA === 0 || varB === 0) return 0;
  return cov / Math.sqrt(varA * varB);
}

/** OLS slope of asset returns on benchmark returns. */
export function beta(asset: number[], benchmark: number[]): number | null {
  const n = Math.min(asset.length, benchmark.length);
  if (n < 2) return null;
  const a = asset.slice(0, n);
  const b = benchmark.slice(0, n);
  const meanA = a.reduce((s, v) => s + v, 0) / n;
  const meanB = b.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    cov += da * db;
    varB += db * db;
  }
  return varB > 0 ? cov / varB : null;
}

export function maxDrawdownPct(values: number[]): number {
  if (values.length < 2) return 0;
  let peak = values[0];
  let worst = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) worst = Math.min(worst, v / peak - 1);
  }
  return round(worst * 100, 2);
}

export function annualizedVolatility(returns: number[], periodsPerYear: number): number {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((s, v) => s + v, 0) / returns.length;
  const variance =
    returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
  return round(Math.sqrt(variance) * Math.sqrt(periodsPerYear) * 100, 2);
}

function downsample(points: ComparePoint[], max = 240): ComparePoint[] {
  if (points.length <= max) return points;
  const step = Math.ceil(points.length / max);
  const out: ComparePoint[] = [];
  for (let i = 0; i < points.length; i += step) out.push(points[i]);
  if (out[out.length - 1]?.t !== points[points.length - 1].t) out.push(points[points.length - 1]);
  return out;
}

function bucketFor(range: ChartRange): number {
  return range === '1' ? 3_600_000 : 86_400_000;
}

export function buildCompare(
  inputs: Array<{ id: string; symbol: string; name: string; points: Array<{ t: number; price: number }> }>,
  btcPoints: Array<{ t: number; price: number }>,
  range: ChartRange,
): Omit<CompareResult, 'source' | 'asOf'> {
  const bucketMs = bucketFor(range);
  const maps = inputs.map((i) => bucketCloses(i.points, bucketMs));
  const btcMap = bucketCloses(btcPoints, bucketMs);
  const buckets = alignBuckets([...maps, btcMap]);
  const periodsPerYear = Math.min((365 * 24 * 3600 * 1000) / bucketMs, 1_000_000);

  if (buckets.length < 2) {
    return {
      range,
      series: inputs.map((i) => ({ id: i.id, symbol: i.symbol, name: i.name, points: [] })),
      metrics: inputs.map((i) => ({
        id: i.id,
        symbol: i.symbol,
        name: i.name,
        returnPct: 0,
        volatilityPct: 0,
        maxDrawdownPct: 0,
        betaVsBtc: null,
        correlationVsBtc: null,
      })),
      correlation: { ids: inputs.map((i) => i.id), matrix: inputs.map(() => inputs.map(() => 0)) },
    };
  }

  const closesById = new Map<string, number[]>();
  const btcCloses = buckets.map((t) => btcMap.get(t) as number);
  const btcReturns = logReturns(btcCloses);

  const series: CompareSeries[] = [];
  const metrics: CompareMetric[] = [];

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const closes = buckets.map((t) => maps[i].get(t) as number);
    closesById.set(input.id, closes);
    const base = closes[0];
    const points =
      base > 0
        ? buckets.map((t, idx) => ({ t, value: round((closes[idx] / base) * 100, 4) }))
        : [];
    series.push({
      id: input.id,
      symbol: input.symbol,
      name: input.name,
      points: downsample(points),
    });

    const returns = logReturns(closes);
    metrics.push({
      id: input.id,
      symbol: input.symbol,
      name: input.name,
      returnPct: round((closes[closes.length - 1] / base - 1) * 100, 2),
      volatilityPct: annualizedVolatility(returns, periodsPerYear),
      maxDrawdownPct: maxDrawdownPct(closes),
      betaVsBtc: input.id === 'bitcoin' ? 1 : beta(returns, btcReturns),
      correlationVsBtc: input.id === 'bitcoin' ? 1 : correlation(returns, btcReturns),
    });
  }

  const matrix = inputs.map((a) =>
    inputs.map((b) => {
      if (a.id === b.id) return 1;
      const ra = logReturns(closesById.get(a.id) ?? []);
      const rb = logReturns(closesById.get(b.id) ?? []);
      return round(correlation(ra, rb), 3);
    }),
  );

  return {
    range,
    series,
    metrics,
    correlation: { ids: inputs.map((i) => i.id), matrix },
  };
}

export async function getCompare(ids: string[], range: ChartRange): Promise<CompareResult> {
  const key = `compare:${ids.join(',')}:${range}`;
  return cached(key, 300, async () => {
    const needBtc = !ids.includes('bitcoin');
    const chartIds = needBtc ? [...ids, 'bitcoin'] : ids;

    const charts = await Promise.all(
      chartIds.map((id) => getChartWithFallback(id, 'usd', range)),
    );

    let marketMeta: Array<{ id: string; symbol: string; name: string }> = [];
    try {
      const markets = await getMarkets('usd', 250);
      marketMeta = markets.data.map((m) => ({ id: m.id, symbol: m.symbol, name: m.name }));
    } catch {
      /* names fall back to ids */
    }
    const meta = new Map(marketMeta.map((m) => [m.id, m]));

    const btcChart = charts[chartIds.indexOf('bitcoin')];
    const inputs = ids.map((id, index) => {
      const m = meta.get(id);
      return {
        id,
        symbol: (m?.symbol ?? id.slice(0, 5)).toUpperCase(),
        name: m?.name ?? id,
        points: charts[index].data,
      };
    });

    const result = buildCompare(inputs, btcChart.data, range);
    return {
      ...result,
      source: charts.every((c) => c.source === 'coingecko') ? 'computed:coingecko' : 'computed:binance',
      asOf: Date.now(),
    };
  });
}
