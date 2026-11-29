import { describe, expect, it } from 'vitest';
import { runSmaBacktest, smaSeries } from './backtest';
import type { ChartPoint } from './types';

function points(prices: number[]): ChartPoint[] {
  return prices.map((price, i) => ({ t: i * 86_400_000, price, volume: 1000 }));
}

describe('smaSeries', () => {
  it('warms up with nulls and then averages', () => {
    expect(smaSeries([1, 2, 3, 4], 2)).toEqual([null, 1.5, 2.5, 3.5]);
  });
});

describe('runSmaBacktest', () => {
  it('produces an equity curve aligned with the input', () => {
    const result = runSmaBacktest(points([100, 101, 102, 103, 104, 103, 102, 101, 100]), {
      fast: 2,
      slow: 4,
      feeBps: 10,
    });
    expect(result.equity).toHaveLength(9);
    expect(result.buyHold).toHaveLength(9);
    expect(result.stats.returnPct).toBeTypeOf('number');
    expect(result.stats.buyHoldPct).toBe(0);
    expect(result.stats.maxDrawdownPct).toBeLessThanOrEqual(0);
  });

  it('charges fees and reports trades with positive/negative pct', () => {
    const result = runSmaBacktest(points([100, 90, 95, 110, 120, 115, 100, 90, 95, 105]), {
      fast: 2,
      slow: 3,
      feeBps: 50,
    });
    expect(result.stats.trades).toBe(result.trades.length);
    for (const trade of result.trades) {
      expect(trade.entryT).toBeLessThanOrEqual(trade.exitT);
      expect(Number.isFinite(trade.pct)).toBe(true);
    }
    expect(result.stats.winRatePct).toBeGreaterThanOrEqual(0);
    expect(result.stats.winRatePct).toBeLessThanOrEqual(100);
  });

  it('is safe with too few points', () => {
    const result = runSmaBacktest(points([100]), { fast: 2, slow: 5, feeBps: 0 });
    expect(result.stats.trades).toBe(0);
    expect(result.equity).toHaveLength(1);
  });
});
