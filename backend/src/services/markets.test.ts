import { describe, expect, it } from 'vitest';
import { normalizeCoinLore, normalizePaprika } from './markets.js';

describe('normalizePaprika', () => {
  it('converts USD values into the requested currency and keeps 7d change', () => {
    const rows = normalizePaprika(
      [
        {
          id: 'btc-bitcoin',
          rank: 1,
          symbol: 'BTC',
          name: 'Bitcoin',
          quotes: {
            USD: {
              price: 60_000,
              market_cap: 1_200_000_000_000,
              volume_24h: 30_000_000_000,
              percent_change_24h: -1.5,
              percent_change_7d: 4.2,
            },
          },
        },
      ],
      16_000,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'btc-bitcoin',
      symbol: 'btc',
      current_price: 960_000_000,
      market_cap: 1_200_000_000_000 * 16_000,
      price_change_percentage_24h: -1.5,
      price_change_percentage_7d_in_currency: 4.2,
    });
  });

  it('drops rows without a USD quote', () => {
    const rows = normalizePaprika(
      [{ id: 'x', rank: 9, symbol: 'X', name: 'X', quotes: {} as never }],
      1,
    );
    expect(rows).toHaveLength(0);
  });

  it('turns non-finite change values into null', () => {
    const rows = normalizePaprika(
      [
        {
          id: 'x',
          rank: 9,
          symbol: 'X',
          name: 'X',
          quotes: {
            USD: {
              price: 1,
              market_cap: 1,
              volume_24h: 1,
              percent_change_24h: Number.NaN,
            },
          },
        },
      ],
      1,
    );
    expect(rows[0].price_change_percentage_24h).toBeNull();
  });
});

describe('normalizeCoinLore', () => {
  it('uses nameid as the CoinGecko-compatible id and converts prices', () => {
    const [row] = normalizeCoinLore(
      [
        {
          id: '90',
          nameid: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          rank: 1,
          price_usd: '60000',
          percent_change_24h: '-2.5',
          percent_change_7d: '3.1',
          market_cap_usd: '1200000000000',
          volume24: 25_000_000_000,
        },
      ],
      16_000,
    );

    expect(row.id).toBe('bitcoin');
    expect(row.current_price).toBe(960_000_000);
    expect(row.price_change_percentage_7d_in_currency).toBe(3.1);
    expect(row.image).toBe('');
  });
});
