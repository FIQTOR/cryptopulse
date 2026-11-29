import type { ChartPoint } from './types';

/**
 * Simple, transparent SMA-crossover backtester. It is intentionally a research
 * toy: long when fast SMA > slow SMA, cash otherwise, fees charged whenever the
 * position flips. No leverage, no shorting, no look-ahead.
 */

export interface BacktestParams {
  fast: number;
  slow: number;
  /** Round-trip fee in basis points, charged on each position change. */
  feeBps: number;
}

export interface BacktestTrade {
  entryT: number;
  exitT: number;
  entryPrice: number;
  exitPrice: number;
  pct: number;
}

export interface BacktestResult {
  equity: Array<{ t: number; value: number }>;
  buyHold: Array<{ t: number; value: number }>;
  trades: BacktestTrade[];
  stats: {
    returnPct: number;
    buyHoldPct: number;
    maxDrawdownPct: number;
    winRatePct: number;
    trades: number;
  };
}

export function smaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function maxDrawdown(equity: number[]): number {
  let peak = equity[0] ?? 0;
  let worst = 0;
  for (const v of equity) {
    if (v > peak) peak = v;
    if (peak > 0) worst = Math.min(worst, v / peak - 1);
  }
  return Math.round(worst * 10000) / 100;
}

export function runSmaBacktest(
  points: ChartPoint[],
  params: BacktestParams,
): BacktestResult {
  const fast = Math.max(1, Math.floor(params.fast));
  const slow = Math.max(fast + 1, Math.floor(params.slow));
  const fee = Math.max(0, params.feeBps) / 10_000;

  const valid = points
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.price) && p.price > 0)
    .sort((a, b) => a.t - b.t);

  const prices = valid.map((p) => p.price);
  const fastSma = smaSeries(prices, fast);
  const slowSma = smaSeries(prices, slow);

  let equity = 100;
  let position = false;
  let entry: { t: number; price: number } | null = null;
  const equityCurve: Array<{ t: number; value: number }> = [];
  const buyHold: Array<{ t: number; value: number }> = [];
  const trades: BacktestTrade[] = [];

  for (let i = 0; i < valid.length; i++) {
    const f = fastSma[i];
    const s = slowSma[i];
    const shouldHold = f !== null && s !== null && f > s;

    if (i > 0 && position) {
      equity *= valid[i].price / valid[i - 1].price;
    }

    if (i > 0 && shouldHold !== position) {
      equity *= 1 - fee;
      if (shouldHold) {
        entry = { t: valid[i].t, price: valid[i].price };
      } else if (entry) {
        const pct = (valid[i].price / entry.price - 1) * 100;
        trades.push({
          entryT: entry.t,
          exitT: valid[i].t,
          entryPrice: entry.price,
          exitPrice: valid[i].price,
          pct: Math.round(pct * 100) / 100,
        });
        entry = null;
      }
      position = shouldHold;
    }

    equityCurve.push({ t: valid[i].t, value: Math.round(equity * 100) / 100 });
    buyHold.push({
      t: valid[i].t,
      value: Math.round((valid[i].price / prices[0]) * 100 * 100) / 100,
    });
  }

  if (position && entry && valid.length > 0) {
    const last = valid[valid.length - 1];
    trades.push({
      entryT: entry.t,
      exitT: last.t,
      entryPrice: entry.price,
      exitPrice: last.price,
      pct: Math.round((last.price / entry.price - 1) * 10000) / 100,
    });
  }

  const wins = trades.filter((t) => t.pct > 0).length;

  return {
    equity: equityCurve,
    buyHold,
    trades,
    stats: {
      returnPct: equityCurve.length
        ? Math.round((equityCurve[equityCurve.length - 1].value - 100) * 100) / 100
        : 0,
      buyHoldPct: buyHold.length
        ? Math.round((buyHold[buyHold.length - 1].value - 100) * 100) / 100
        : 0,
      maxDrawdownPct: maxDrawdown(equityCurve.map((p) => p.value)),
      winRatePct: trades.length ? Math.round((wins / trades.length) * 1000) / 10 : 0,
      trades: trades.length,
    },
  };
}
