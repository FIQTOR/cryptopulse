import { cached } from '../cache.js';
import { computeAnalytics } from './analytics.js';
import { getChartWithFallback } from './charts.js';
import { getFxRates } from './fx.js';
import { getGlobalWithFallback } from './global.js';
import { getMarkets } from './markets.js';
import type { Currency, MarketCoin, MarketContext } from '../types.js';

/**
 * Market-regime context built from data we already fetch.
 *
 * - Altseason index: share of the top 50 (stablecoins excluded) that beat BTC
 *   over 30 days. >75% = altseason, <25% = Bitcoin season.
 * - Total market cap / BTC dominance history: approximated from the top coins'
 *   historical prices × current circulating supply. CoinGecko's exact global
 *   chart endpoint is Pro-only, so this is the best free approximation.
 */

const STABLE_SYMBOLS = new Set([
  'usdt', 'usdc', 'dai', 'fdusd', 'tusd', 'usde', 'usds', 'busd', 'usdd',
  'pyusd', 'frax', 'lusd', 'usdt0', 'usd1', 'rlusd', 'susds', 'usdf',
]);

const round = (n: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

const dayKey = (t: number) => Math.floor(t / 86_400_000);

export function altseasonFrom(markets: MarketCoin[]): {
  index: number;
  label: string;
  btcReturn: number | null;
  altReturn: number | null;
  breadth: { up: number; total: number };
  topOutperformers: Array<{ id: string; symbol: string; name: string; change30d: number }>;
} {
  const top = markets.slice(0, 50);
  const btc = markets.find((c) => c.id === 'bitcoin');
  const btcReturn = btc?.price_change_percentage_30d_in_currency ?? null;
  const eligible = top.filter(
    (c) =>
      !STABLE_SYMBOLS.has(c.symbol.toLowerCase()) &&
      c.price_change_percentage_30d_in_currency !== null &&
      c.price_change_percentage_30d_in_currency !== undefined,
  );

  const threshold = btcReturn ?? 0;
  const outperformers = eligible.filter(
    (c) => (c.price_change_percentage_30d_in_currency as number) > threshold,
  );
  const index = eligible.length ? round((outperformers.length / eligible.length) * 100, 1) : 0;
  const altReturn = eligible.length
    ? round(
        eligible.reduce((s, c) => s + (c.price_change_percentage_30d_in_currency as number), 0) /
          eligible.length,
        2,
      )
    : null;

  return {
    index,
    label: index > 75 ? 'Altseason' : index < 25 ? 'Bitcoin season' : 'Neutral',
    btcReturn,
    altReturn,
    breadth: {
      up: eligible.filter((c) => (c.price_change_percentage_30d_in_currency as number) > 0).length,
      total: eligible.length,
    },
    topOutperformers: [...outperformers]
      .sort(
        (a, b) =>
          (b.price_change_percentage_30d_in_currency as number) -
          (a.price_change_percentage_30d_in_currency as number),
      )
      .slice(0, 5)
      .map((c) => ({
        id: c.id,
        symbol: c.symbol.toUpperCase(),
        name: c.name,
        change30d: round(c.price_change_percentage_30d_in_currency as number, 2),
      })),
  };
}

interface HistoryResult {
  total: Array<{ t: number; value: number }>;
  btcDominance: Array<{ t: number; value: number }>;
}

/** Approximate global market-cap history from the top 8 coins (cached 6h). */
async function marketCapHistory(markets: MarketCoin[]): Promise<HistoryResult> {
  return cached('market:capHistory:90', 6 * 3600, async () => {
    const top = markets
      .filter((c) => (c.circulating_supply ?? 0) > 0 && c.market_cap_rank > 0)
      .slice(0, 8);

    const charts = await Promise.allSettled(
      top.map((c) => getChartWithFallback(c.id, 'usd', '90')),
    );

    const coins: Array<{
      id: string;
      supply: number;
      byDay: Map<number, number>;
    }> = [];

    charts.forEach((res, i) => {
      if (res.status !== 'fulfilled') return;
      const byDay = new Map<number, number>();
      for (const p of res.value.data) byDay.set(dayKey(p.t), p.price);
      coins.push({ id: top[i].id, supply: top[i].circulating_supply ?? 0, byDay });
    });

    if (coins.length < 3) return { total: [], btcDominance: [] };

    const base = coins.find((c) => c.id === 'bitcoin') ?? coins[0];
    const days = [...base.byDay.keys()].sort((a, b) => a - b);
    const btc = coins.find((c) => c.id === 'bitcoin');
    const total: Array<{ t: number; value: number }> = [];
    const btcDominance: Array<{ t: number; value: number }> = [];

    for (const day of days) {
      let sum = 0;
      let btcCap = 0;
      for (const coin of coins) {
        const price = coin.byDay.get(day);
        if (price === undefined) continue;
        const cap = price * coin.supply;
        sum += cap;
        if (coin.id === 'bitcoin') btcCap = cap;
      }
      if (sum <= 0) continue;
      const t = day * 86_400_000;
      total.push({ t, value: round(sum, 2) });
      if (btc && btcCap > 0) {
        btcDominance.push({ t, value: round((btcCap / sum) * 100, 3) });
      }
    }

    return { total, btcDominance };
  });
}

export async function getMarketContext(currency: Currency): Promise<MarketContext> {
  const key = `market-context:${currency}`;
  return cached(key, 600, async () => {
    const [markets, global, fx] = await Promise.all([
      getMarkets('usd', 250),
      getGlobalWithFallback(currency),
      getFxRates(),
    ]);

    const alt = altseasonFrom(markets.data);
    const notes: string[] = [];

    let btcVolatility30d = 0;
    try {
      const btcChart = await getChartWithFallback('bitcoin', 'usd', '30');
      btcVolatility30d = computeAnalytics(btcChart.data, '30').volatilityPct;
    } catch {
      notes.push('Volatilitas BTC 30d tidak tersedia saat ini.');
    }

    let history: HistoryResult = { total: [], btcDominance: [] };
    try {
      history = await marketCapHistory(markets.data);
    } catch {
      notes.push('Histori market cap tidak tersedia.');
    }
    if (history.total.length < 5) {
      notes.push(
        'Histori market cap merupakan aproksimasi dari 8 koin teratas (harga historis × supply saat ini); endpoint global-histori CoinGecko berbayar.',
      );
    }

    const rate = fx[currency] ?? 1;
    const totalHistory = history.total.map((p) => ({ t: p.t, value: p.value * rate }));
    const dominanceChange =
      history.btcDominance.length >= 2
        ? round(
            history.btcDominance[history.btcDominance.length - 1].value -
              history.btcDominance[0].value,
            2,
          )
        : null;

    return {
      currency,
      altseasonIndex: alt.index,
      altseasonLabel: alt.label,
      btcReturn30d: alt.btcReturn,
      altReturn30d: alt.altReturn,
      btcDominance: global.data.btcDominance,
      dominanceChange30d: dominanceChange,
      btcVolatility30d,
      totalMarketCap: global.data.totalMarketCap,
      totalMarketCapHistory: totalHistory,
      btcDominanceHistory: history.btcDominance,
      breadth30d: alt.breadth,
      topOutperformers: alt.topOutperformers,
      source: `computed:${markets.source}+${global.source}`,
      asOf: Date.now(),
      notes,
    };
  });
}
