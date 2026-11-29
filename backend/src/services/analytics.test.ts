import { describe, expect, it } from 'vitest';
import { computeAnalytics, type PricePoint } from './analytics.js';

const DAY = 86_400_000;

function series(prices: number[], step = DAY): PricePoint[] {
  return prices.map((price, i) => ({ t: i * step, price, volume: 1000 + i * 100 }));
}

describe('computeAnalytics', () => {
  it('computes return, high/low, drawdown and daily extremes', () => {
    const a = computeAnalytics(series([100, 110, 90, 120]), '30');

    expect(a.changePct).toBe(20);
    expect(a.high).toBe(120);
    expect(a.low).toBe(90);
    expect(a.maxDrawdownPct).toBeCloseTo(-18.18, 2);
    expect(a.fromHighPct).toBe(0);
    expect(a.bestDayPct).toBeCloseTo(33.33, 2);
    expect(a.worstDayPct).toBeCloseTo(-18.18, 2);
    expect(a.points).toBe(4);
    expect(a.samplingHours).toBe(24);
  });

  it('reports the distance from the high when below it', () => {
    const a = computeAnalytics(series([100, 200, 150]), '7');
    expect(a.fromHighPct).toBeCloseTo(-25, 2);
    expect(a.maxDrawdownPct).toBeCloseTo(-25, 2);
  });

  it('annualises volatility and returns zero for a constant growth rate', () => {
    const a = computeAnalytics(series([100, 200, 400, 800]), '365');
    expect(a.volatilityPct).toBe(0);
    expect(a.sharpe).toBe(0);
  });

  it('handles empty and single-point series without NaN', () => {
    for (const points of [[], series([100])]) {
      const a = computeAnalytics(points, '1');
      expect(a.points).toBe(points.length);
      expect(a.changePct).toBe(0);
      expect(Number.isFinite(a.volatilityPct)).toBe(true);
    }
  });

  it('ignores invalid prices and unsorted input', () => {
    const a = computeAnalytics(
      [
        { t: 2 * DAY, price: 120, volume: 10 },
        { t: 0, price: 100, volume: 10 },
        { t: DAY, price: Number.NaN, volume: 10 },
        { t: 3 * DAY, price: -5, volume: 10 },
      ],
      '7',
    );
    expect(a.points).toBe(2);
    expect(a.changePct).toBe(20);
  });

  it('compares last volume with the window average', () => {
    const a = computeAnalytics(
      [
        { t: 0, price: 100, volume: 100 },
        { t: DAY, price: 100, volume: 100 },
        { t: 2 * DAY, price: 100, volume: 300 },
      ],
      '7',
    );
    expect(a.avgVolume).toBe(166.67);
    expect(a.volumeChangePct).toBe(80);
  });
});
