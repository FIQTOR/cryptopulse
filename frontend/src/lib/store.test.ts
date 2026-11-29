import { beforeEach, describe, expect, it } from 'vitest';
import { migrateSettings, selectPriceLevels, usePortfolio, useSettings } from './store';
import type { Holding } from './types';

function holding(overrides: Partial<Holding> = {}): Holding {
  return {
    coinId: 'bitcoin',
    symbol: 'btc',
    name: 'Bitcoin',
    amount: 1,
    buyPrice: 100,
    currency: 'usd',
    ...overrides,
  };
}

beforeEach(() => {
  usePortfolio.setState({ holdings: [] });
  useSettings.setState({ mode: 'simple', currency: 'usd' });
});

describe('settings migration', () => {
  it('defaults legacy state to simple mode and USD', () => {
    expect(migrateSettings({})).toMatchObject({ mode: 'simple', currency: 'usd', theme: 'dark' });
  });

  it('keeps an explicit advanced mode and light theme', () => {
    expect(migrateSettings({ mode: 'advanced', theme: 'light', currency: 'idr' })).toMatchObject({
      mode: 'advanced',
      theme: 'light',
      currency: 'idr',
    });
  });

  it('returns a stable empty array for coins without price levels', () => {
    const select = selectPriceLevels('no-such-coin');
    const first = select(useSettings.getState());
    const second = select(useSettings.getState());

    // An unstable [] here makes React loop with "Maximum update depth exceeded".
    expect(first).toBe(second);
    expect(first).toEqual([]);
  });

  it('returns the stored levels for a coin that has them', () => {
    useSettings.setState({ priceLevels: { bitcoin: [100, 200] } });
    expect(selectPriceLevels('bitcoin')(useSettings.getState())).toEqual([100, 200]);
    useSettings.setState({ priceLevels: {} });
  });

  it('toggles between simple and advanced', () => {
    useSettings.getState().toggleMode();
    expect(useSettings.getState().mode).toBe('advanced');
    useSettings.getState().toggleMode();
    expect(useSettings.getState().mode).toBe('simple');
  });
});

describe('portfolio costs', () => {
  it('uses a weighted average buy price when adding the same coin twice', () => {
    usePortfolio.getState().add(holding({ amount: 1, buyPrice: 100 }));
    usePortfolio.getState().add(holding({ amount: 3, buyPrice: 200 }));

    const [btc] = usePortfolio.getState().holdings;
    expect(btc.amount).toBe(4);
    expect(btc.buyPrice).toBe(175);
  });

  it('keeps separate coins and removes by id', () => {
    usePortfolio.getState().add(holding());
    usePortfolio.getState().add(holding({ coinId: 'ethereum', symbol: 'eth', name: 'Ethereum' }));

    expect(usePortfolio.getState().holdings).toHaveLength(2);
    usePortfolio.getState().remove('bitcoin');
    expect(usePortfolio.getState().holdings.map((h) => h.coinId)).toEqual(['ethereum']);
  });
});
