import { describe, expect, it } from 'vitest';
import { aggregateDerivatives, liquidationBands } from './derivatives.js';

const rows = [
  {
    market: 'Binance (Futures)',
    symbol: 'BTCUSDT',
    coin_id: 'bitcoin',
    contract_type: 'perpetual',
    price: '100',
    index: '99',
    basis: '1.01',
    funding_rate: '0.01',
    open_interest: '600',
    volume_24h: '1000',
  },
  {
    market: 'Bybit (Futures)',
    symbol: 'BTCUSDT',
    coin_id: 'bitcoin',
    contract_type: 'perpetual',
    price: '101',
    index: '100',
    basis: '1',
    funding_rate: '0.02',
    open_interest: '400',
    volume_24h: '500',
  },
  {
    market: 'Binance (Futures)',
    symbol: 'ETHUSDT',
    coin_id: 'ethereum',
    contract_type: 'perpetual',
    price: '20',
    index: '20',
    basis: '0',
    funding_rate: '0.005',
    open_interest: '900',
    volume_24h: '300',
  },
  {
    market: 'Binance (Futures)',
    symbol: 'BTCUSDT_260327',
    coin_id: 'bitcoin',
    contract_type: 'current_quarter',
    price: '105',
    index: '100',
    basis: '5',
    funding_rate: '0',
    open_interest: '9999',
    volume_24h: '10',
  },
];

describe('aggregateDerivatives', () => {
  it('filters perpetual contracts for the requested coin', () => {
    const agg = aggregateDerivatives(rows, 'bitcoin');
    expect(agg).not.toBeNull();
    expect(agg!.exchanges).toHaveLength(2);
    expect(agg!.openInterestUsd).toBe(1000);
    expect(agg!.volume24hUsd).toBe(1500);
  });

  it('weights funding and mark price by open interest', () => {
    const agg = aggregateDerivatives(rows, 'bitcoin')!;
    expect(agg.fundingRatePct).toBeCloseTo(0.014, 6);
    expect(agg.markPrice).toBeCloseTo(100.4, 6);
    expect(agg.indexPrice).toBeCloseTo(99.4, 6);
    expect(agg.exchanges[0].market).toBe('Binance (Futures)');
  });

  it('returns null when the coin has no perpetual market', () => {
    expect(aggregateDerivatives(rows, 'dogecoin')).toBeNull();
  });
});

describe('liquidationBands', () => {
  it('places long bands below and short bands above the mark', () => {
    const bands = liquidationBands(100, 1000, [10, 100]);
    expect(bands).toHaveLength(2);
    expect(bands[0].longPrice).toBe(90);
    expect(bands[0].shortPrice).toBe(110);
    expect(bands[0].longUsd).toBe(250);
    expect(bands[1].longPrice).toBe(99);
    expect(bands[1].shortPrice).toBe(101);
  });

  it('returns no bands without price or open interest', () => {
    expect(liquidationBands(0, 1000)).toEqual([]);
    expect(liquidationBands(100, 0)).toEqual([]);
  });
});
