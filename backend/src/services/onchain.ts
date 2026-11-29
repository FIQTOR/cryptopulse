import { cached } from '../cache.js';
import { fetchJson } from '../http.js';
import { log } from '../log.js';
import type {
  ChartRange,
  OnchainGlobal,
  OnchainMetric,
  OnchainPoint,
  OnchainResult,
} from '../types.js';

/**
 * On-chain / DeFi context from free, keyless sources.
 *
 * - Bitcoin network metrics: blockchain.info charts (addresses, hash rate,
 *   transactions, mempool, on-chain USD volume, difficulty).
 * - DeFi TVL: DefiLlama (per protocol and global).
 * - Stablecoin supply: DefiLlama stablecoins.
 *
 * Coins without a free on-chain mapping return `supported:false` with a clear
 * reason instead of failing the page.
 */

const BLOCKCHAIN = 'https://api.blockchain.info/charts';
const LLAMA = 'https://api.llama.fi';
const STABLES = 'https://stablecoins.llama.fi';

const TIMESPAN: Record<ChartRange, string> = {
  '1': '24hours',
  '7': '7days',
  '30': '30days',
  '90': '90days',
  '365': '1year',
  max: 'all',
};

const DAYS: Record<ChartRange, number> = {
  '1': 2,
  '7': 7,
  '30': 30,
  '90': 90,
  '365': 365,
  max: 3650,
};

const BTC_METRICS: Array<{ chart: string; key: string; label: string; unit: string }> = [
  { chart: 'n-unique-addresses', key: 'active-addresses', label: 'Active addresses', unit: 'addresses' },
  { chart: 'n-transactions', key: 'transactions', label: 'Transactions per day', unit: 'tx' },
  { chart: 'hash-rate', key: 'hash-rate', label: 'Hash rate', unit: 'H/s' },
  { chart: 'mempool-size', key: 'mempool-size', label: 'Mempool size', unit: 'bytes' },
  { chart: 'estimated-transaction-volume-usd', key: 'onchain-volume', label: 'On-chain volume', unit: 'USD' },
  { chart: 'difficulty', key: 'difficulty', label: 'Mining difficulty', unit: 'difficulty' },
];

const PROTOCOL_SLUGS: Record<string, string> = {
  uniswap: 'uniswap',
  aave: 'aave',
  'lido-dao': 'lido',
  maker: 'maker',
  'makerdao': 'maker',
  compound: 'compound',
  curve: 'curve-dex',
  'curve-dao-token': 'curve-dex',
  pancakeswap: 'pancakeswap',
  synthetix: 'synthetix',
  balancer: 'balancer',
  sushiswap: 'sushiswap',
  gmx: 'gmx',
  'dydx-chain': 'dydx',
  eigenlayer: 'eigenlayer',
  ethena: 'ethena',
  pendle: 'pendle',
  jupiter: 'jupiter',
  raydium: 'raydium',
  thorchain: 'thorchain',
  'justlend': 'justlend',
};

function round(n: number, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function changePct(first: number, last: number): number | null {
  if (!(first > 0) || !Number.isFinite(last)) return null;
  return round((last / first - 1) * 100, 2);
}

function trim<T extends { t: number }>(series: T[], days: number): T[] {
  if (days <= 0) return series;
  const cutoff = Date.now() - days * 86_400_000;
  return series.filter((p) => p.t >= cutoff);
}

async function blockchainMetric(
  chart: string,
  key: string,
  label: string,
  unit: string,
  days: ChartRange,
): Promise<OnchainMetric | null> {
  try {
    const raw = await fetchJson<{
      values?: Array<{ x: number; y: number }>;
      unit?: string;
    }>(`${BLOCKCHAIN}/${chart}?format=json&timespan=${TIMESPAN[days]}`);
    const values = (raw.values ?? []).filter(
      (v) => Number.isFinite(v.x) && Number.isFinite(v.y),
    );
    if (values.length === 0) return null;
    const series: OnchainPoint[] = values.map((v) => ({ t: v.x * 1000, v: v.y }));
    const latest = series[series.length - 1].v;
    return {
      key,
      label,
      unit: raw.unit ?? unit,
      latest,
      changePct: changePct(series[0].v, latest),
      series: trim(series, DAYS[days]),
    };
  } catch (err) {
    log.debug('onchain metric failed', {
      chart,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

async function protocolMetric(coinId: string, days: ChartRange): Promise<OnchainMetric | null> {
  const slug = PROTOCOL_SLUGS[coinId];
  if (!slug) return null;
  try {
    const raw = await fetchJson<{
      name?: string;
      tvl?: Array<{ date: number; totalLiquidityUSD: number }>;
    }>(`${LLAMA}/protocol/${slug}`);
    const tvl = (raw.tvl ?? []).filter(
      (p) => Number.isFinite(p.date) && Number.isFinite(p.totalLiquidityUSD),
    );
    if (tvl.length === 0) return null;
    const series: OnchainPoint[] = tvl.map((p) => ({ t: p.date * 1000, v: p.totalLiquidityUSD }));
    const latest = series[series.length - 1].v;
    return {
      key: 'defi-tvl',
      label: 'DeFi TVL',
      unit: 'USD',
      latest,
      changePct: changePct(series[0].v, latest),
      series: trim(series, DAYS[days]),
    };
  } catch {
    return null;
  }
}

interface StablecoinListItem {
  id: string;
  name: string;
  symbol: string;
  gecko_id?: string | null;
  circulating?: Record<string, number>;
  circulatingPrevDay?: Record<string, number>;
}

async function stablecoinMetric(coinId: string, days: ChartRange): Promise<OnchainMetric | null> {
  try {
    const list = await cached('onchain:stablecoins:list', 3600, () =>
      fetchJson<{ peggedAssets?: StablecoinListItem[] }>(
        `${STABLES}/stablecoins?includePrices=true`,
      ),
    );
    const asset = (list.peggedAssets ?? []).find((a) => a.gecko_id === coinId);
    if (!asset) return null;

    const current =
      Number(asset.circulating?.peggedUSD) ||
      Object.values(asset.circulating ?? {}).reduce((s, v) => s + Number(v || 0), 0);

    let series: OnchainPoint[] = [];
    try {
      const detail = await cached(`onchain:stablecoin:${asset.id}`, 3600, () =>
        fetchJson<{
          tokens?: Array<{ date: number; tokens?: Record<string, number> }>;
        }>(`${STABLES}/stablecoin/${asset.id}`),
      );
      series = (detail.tokens ?? [])
        .map((row) => ({
          t: row.date * 1000,
          v: Object.values(row.tokens ?? {}).reduce((s, v) => s + Number(v || 0), 0),
        }))
        .filter((p) => Number.isFinite(p.t) && p.v > 0)
        .sort((a, b) => a.t - b.t);
    } catch {
      /* current supply is still useful */
    }

    if (series.length === 0 && current > 0) {
      series = [{ t: Date.now(), v: current }];
    }
    if (series.length === 0) return null;

    const latest = series[series.length - 1].v;
    return {
      key: 'stablecoin-supply',
      label: `${asset.symbol} circulating supply`,
      unit: 'USD',
      latest,
      changePct: changePct(series[0].v, latest),
      series: trim(series, DAYS[days]),
    };
  } catch {
    return null;
  }
}

async function chainTvlMetric(chain: string, days: ChartRange): Promise<OnchainMetric | null> {
  try {
    const raw = await fetchJson<Array<{ date: number; tvl: number }>>(
      `${LLAMA}/v2/historicalChainTvl/${encodeURIComponent(chain)}`,
    );
    const series = (raw ?? [])
      .filter((p) => Number.isFinite(p.date) && Number.isFinite(p.tvl))
      .map((p) => ({ t: p.date * 1000, v: p.tvl }))
      .sort((a, b) => a.t - b.t);
    if (series.length === 0) return null;
    const latest = series[series.length - 1].v;
    return {
      key: 'chain-tvl',
      label: `DeFi TVL on ${chain}`,
      unit: 'USD',
      latest,
      changePct: changePct(series[0].v, latest),
      series: trim(series, DAYS[days]),
    };
  } catch {
    return null;
  }
}

export async function getOnchain(coinId: string, days: ChartRange): Promise<OnchainResult> {
  const key = `onchain:${coinId}:${days}`;
  return cached(key, 600, async () => {
    const base: OnchainResult = {
      id: coinId,
      supported: false,
      kind: 'none',
      source: 'blockchain.info+defillama',
      asOf: Date.now(),
      metrics: [],
      reason: 'Belum ada metrik on-chain gratis untuk koin ini.',
      notes: [],
    };

    const metrics: OnchainMetric[] = [];

    if (coinId === 'bitcoin') {
      const results = await Promise.all(
        BTC_METRICS.map((m) =>
          blockchainMetric(m.chart, m.key, m.label, m.unit, days),
        ),
      );
      metrics.push(...results.filter((m): m is OnchainMetric => m !== null));
    }

    if (coinId === 'ethereum') {
      const chain = await chainTvlMetric('Ethereum', days);
      if (chain) metrics.push(chain);
    }

    const [protocol, stable] = await Promise.all([
      protocolMetric(coinId, days),
      stablecoinMetric(coinId, days),
    ]);
    if (protocol) metrics.push(protocol);
    if (stable) metrics.push(stable);

    if (metrics.length === 0) {
      return {
        ...base,
        reason:
          'Sumber gratis (blockchain.info/DefiLlama) tidak menyediakan metrik untuk koin ini.',
      };
    }

    const kind: OnchainResult['kind'] =
      coinId === 'bitcoin'
        ? 'bitcoin'
        : stable
          ? 'stablecoin'
          : protocol
            ? 'protocol'
            : 'chain';

    return {
      id: coinId,
      supported: true,
      kind,
      source: coinId === 'bitcoin' ? 'blockchain.info' : 'defillama',
      asOf: Date.now(),
      metrics,
      reason: null,
      notes:
        kind === 'bitcoin'
          ? ['Metrik jaringan Bitcoin dari blockchain.info (gratis, tanpa key).']
          : ['Metrik DeFi/stablecoin dari DefiLlama (gratis, tanpa key).'],
    };
  });
}

export async function getOnchainGlobal(): Promise<OnchainGlobal> {
  return cached('onchain:global', 3600, async () => {
    const empty: OnchainGlobal = {
      defiTvlUsd: 0,
      defiTvlHistory: [],
      stablecoinUsd: 0,
      stablecoinHistory: [],
      chains: 0,
      source: 'defillama',
      asOf: Date.now(),
    };

    const [tvl, stable, chains] = await Promise.allSettled([
      fetchJson<Array<{ date: number; tvl: number }>>(`${LLAMA}/v2/historicalChainTvl`),
      fetchJson<Array<{ date: number; totalCirculating?: Record<string, number> }>>(
        `${STABLES}/stablecoincharts/all`,
      ),
      fetchJson<Array<{ name: string }>>(`${LLAMA}/v2/chains`),
    ]);

    const tvlSeries =
      tvl.status === 'fulfilled'
        ? tvl.value
            .filter((p) => Number.isFinite(p.date) && Number.isFinite(p.tvl))
            .map((p) => ({ t: p.date * 1000, v: p.tvl }))
            .sort((a, b) => a.t - b.t)
        : [];

    const stableSeries =
      stable.status === 'fulfilled'
        ? stable.value
            .map((p) => ({
              t: p.date * 1000,
              v: Number(p.totalCirculating?.peggedUSD) || 0,
            }))
            .filter((p) => Number.isFinite(p.t) && p.v > 0)
            .sort((a, b) => a.t - b.t)
        : [];

    const stableTotal = stableSeries.length
      ? stableSeries[stableSeries.length - 1].v
      : 0;

    return {
      defiTvlUsd: tvlSeries.length ? round(tvlSeries[tvlSeries.length - 1].v, 2) : 0,
      defiTvlHistory: trim(tvlSeries, 90),
      stablecoinUsd: round(stableTotal, 2),
      stablecoinHistory: trim(stableSeries, 90),
      chains: chains.status === 'fulfilled' ? chains.value.length : 0,
      source: 'defillama',
      asOf: Date.now(),
    };
  });
}
