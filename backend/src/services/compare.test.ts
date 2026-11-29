import { describe, expect, it } from 'vitest';
import {
  alignBuckets,
  beta,
  bucketCloses,
  buildCompare,
  correlation,
  logReturns,
  maxDrawdownPct,
} from './compare.js';

const DAY = 86_400_000;

describe('compare helpers', () => {
  it('keeps the last close per bucket and intersects timestamps', () => {
    const a = bucketCloses(
      [
        { t: 0, price: 100 },
        { t: 1000, price: 101 },
        { t: DAY, price: 110 },
      ],
      DAY,
    );
    const b = bucketCloses(
      [
        { t: 0, price: 10 },
        { t: DAY, price: 12 },
        { t: 2 * DAY, price: 13 },
      ],
      DAY,
    );
    expect(a.get(0)).toBe(101);
    expect(alignBuckets([a, b])).toEqual([0, DAY]);
  });

  it('computes correlation and beta on identical series', () => {
    const a = logReturns([100, 110, 99]);
    const b = logReturns([50, 55, 49.5]);
    expect(correlation(a, b)).toBeCloseTo(1, 10);
    expect(beta(a, b)).toBeCloseTo(1, 10);
  });

  it('returns zero correlation for a flat series', () => {
    expect(correlation([0, 0, 0], [1, 2, 3])).toBe(0);
  });

  it('computes max drawdown', () => {
    expect(maxDrawdownPct([100, 120, 60, 90])).toBe(-50);
    expect(maxDrawdownPct([100])).toBe(0);
  });
});

describe('buildCompare', () => {
  const btc = [
    { t: 0, price: 100 },
    { t: DAY, price: 110 },
    { t: 2 * DAY, price: 99 },
  ];
  const eth = [
    { t: 0, price: 100 },
    { t: DAY, price: 90 },
    { t: 2 * DAY, price: 110 },
  ];

  it('normalizes every series to 100 and emits a symmetric matrix', () => {
    const result = buildCompare(
      [
        { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', points: btc },
        { id: 'ethereum', symbol: 'ETH', name: 'Ethereum', points: eth },
      ],
      btc,
      '30',
    );

    expect(result.series).toHaveLength(2);
    expect(result.series[0].points[0].value).toBe(100);
    expect(result.series[1].points[0].value).toBe(100);
    expect(result.series[1].points[2].value).toBe(110);

    const btcMetric = result.metrics.find((m) => m.id === 'bitcoin')!;
    expect(btcMetric.returnPct).toBe(-1);
    expect(btcMetric.betaVsBtc).toBe(1);
    expect(btcMetric.correlationVsBtc).toBe(1);

    const ethMetric = result.metrics.find((m) => m.id === 'ethereum')!;
    expect(ethMetric.returnPct).toBe(10);
    expect(ethMetric.maxDrawdownPct).toBe(-10);

    expect(result.correlation.matrix[0][0]).toBe(1);
    expect(result.correlation.matrix[1][1]).toBe(1);
    expect(result.correlation.matrix[0][1]).toBe(result.correlation.matrix[1][0]);
    expect(result.correlation.matrix[0][1]).toBeLessThan(0);
  });

  it('degrades gracefully with too few shared buckets', () => {
    const result = buildCompare(
      [{ id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin', points: [{ t: 0, price: 100 }] }],
      [{ t: 0, price: 100 }],
      '7',
    );
    expect(result.series[0].points).toEqual([]);
    expect(result.metrics[0].returnPct).toBe(0);
  });
});
