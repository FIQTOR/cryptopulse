import { cached, TTL } from '../cache.js';
import { breaker } from '../circuit.js';
import { log } from '../log.js';
import * as cg from './coingecko.js';
import { getMarkets } from './markets.js';
import type { Currency, GlobalData, MarketCoin, Sourced } from '../types.js';

/**
 * Global market stats with failover:
 *   CoinGecko /global -> derived from the top-250 market table.
 */
export async function getGlobalWithFallback(currency: Currency): Promise<Sourced<GlobalData>> {
  try {
    const data = await cg.getGlobal(currency);
    breaker('global:coingecko').success();
    return { data, source: 'coingecko' };
  } catch (err) {
    breaker('global:coingecko').failure(err);
    log.warn('global source failed, deriving from markets', {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const markets = await getMarkets(currency, 250);
  return {
    data: await cached(`global:derived:${currency}`, TTL.prices, async () =>
      deriveGlobal(markets.data, currency),
    ),
    source: `derived:${markets.source}`,
  };
}

export function deriveGlobal(coins: MarketCoin[], currency: Currency): GlobalData {
  const totalMarketCap = coins.reduce((sum, c) => sum + (c.market_cap || 0), 0);
  const totalVolume = coins.reduce((sum, c) => sum + (c.total_volume || 0), 0);
  const btc = coins.find((c) => c.id === 'bitcoin');
  const eth = coins.find((c) => c.id === 'ethereum');

  const weightedChange =
    totalMarketCap > 0
      ? coins.reduce(
          (sum, c) => sum + (c.price_change_percentage_24h ?? 0) * (c.market_cap || 0),
          0,
        ) / totalMarketCap
      : 0;

  return {
    totalMarketCap,
    totalVolume,
    btcDominance: btc && totalMarketCap > 0 ? (btc.market_cap / totalMarketCap) * 100 : 0,
    ethDominance: eth && totalMarketCap > 0 ? (eth.market_cap / totalMarketCap) * 100 : 0,
    marketCapChange24h: weightedChange,
    activeCryptocurrencies: coins.length,
    currency,
  };
}
