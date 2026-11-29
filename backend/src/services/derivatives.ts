import { cached } from '../cache.js';
import { config } from '../config.js';
import { breaker } from '../circuit.js';
import { fetchJson } from '../http.js';
import { log } from '../log.js';
import { BINANCE_PAIRS } from './binanceMap.js';
import type {
  DerivativeExchange,
  Derivatives,
  LiquidationBand,
} from '../types.js';

/**
 * Derivatives analytics.
 *
 * Primary source: CoinGecko `/derivatives` (free, keyless) — one aggregate
 * snapshot of funding, open interest, basis, mark/index price and volume across
 * dozens of exchanges. It is cached and never allowed to break the coin page.
 *
 * Optional enrichment: Binance USDⓈ-M futures (`fapi.binance.com`) for funding
 * history, OI history, next funding time and the long/short account ratio.
 * Some networks block fapi; when that happens every enrichment call fails
 * fast in parallel and the response simply says so in `notes`.
 */

interface CgDerivative {
  market?: string;
  symbol?: string;
  index_id?: string;
  coin_id?: string | null;
  price?: number | string;
  index?: number | string;
  basis?: number | string;
  funding_rate?: number | string;
  open_interest?: number | string;
  volume_24h?: number | string;
  contract_type?: string;
}

interface BinanceFunding {
  fundingTime: number;
  fundingRate: string;
}

interface BinanceOi {
  sumOpenInterest: string;
  sumOpenInterestValue: string;
  timestamp: number;
}

interface BinanceRatio {
  longShortRatio: string;
  timestamp: number;
}

interface BinancePremium {
  markPrice: string;
  indexPrice: string;
  lastFundingRate: string;
  nextFundingTime: number;
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nullable(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const round = (n: number, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

function cgBase(): string {
  return config.coingecko.proApiKey ? config.coingecko.proBaseUrl : config.coingecko.baseUrl;
}

export function aggregateDerivatives(rows: CgDerivative[], coinId: string): {
  exchanges: DerivativeExchange[];
  markPrice: number;
  indexPrice: number;
  basisPct: number;
  fundingRatePct: number | null;
  openInterestUsd: number;
  volume24hUsd: number;
  symbol: string;
} | null {
  const mine = rows.filter(
    (r) =>
      r?.coin_id === coinId &&
      (!r.contract_type || r.contract_type.toLowerCase().includes('perpetual')),
  );
  if (mine.length === 0) return null;

  let oiTotal = 0;
  let oiWeight = 0;
  let priceWeighted = 0;
  let indexWeighted = 0;
  let basisWeighted = 0;
  let fundingWeighted = 0;
  let fundingCount = 0;
  let volume = 0;

  const exchanges: DerivativeExchange[] = [];
  for (const row of mine) {
    const oi = Math.max(0, num(row.open_interest));
    const weight = oi > 0 ? oi : 1;
    const price = num(row.price);
    const index = num(row.index);
    const funding = nullable(row.funding_rate);
    const basis = nullable(row.basis);

    oiTotal += oi;
    oiWeight += weight;
    if (price > 0) priceWeighted += price * weight;
    if (index > 0) indexWeighted += index * weight;
    if (basis !== null) basisWeighted += basis * weight;
    if (funding !== null) {
      fundingWeighted += funding * weight;
      fundingCount++;
    }
    volume += num(row.volume_24h);

    exchanges.push({
      market: row.market ?? 'Unknown',
      symbol: row.symbol ?? '',
      fundingRatePct: funding,
      basisPct: basis,
      openInterestUsd: oi,
      volume24hUsd: num(row.volume_24h),
      price,
    });
  }

  exchanges.sort((a, b) => b.openInterestUsd - a.openInterestUsd);

  return {
    exchanges,
    markPrice: round(priceWeighted / oiWeight, 8),
    indexPrice: round(indexWeighted / oiWeight, 8),
    basisPct: round(basisWeighted / oiWeight, 4),
    fundingRatePct: fundingCount ? round(fundingWeighted / oiWeight, 6) : null,
    openInterestUsd: round(oiTotal, 2),
    volume24hUsd: round(volume, 2),
    symbol: (mine[0].symbol ?? '').replace(/USDT|USD|PERP$/i, '').slice(0, 10) || coinId.slice(0, 6).toUpperCase(),
  };
}

/** Approximate liquidation clusters by leverage tier (not exchange feeds). */
export function liquidationBands(
  markPrice: number,
  openInterestUsd: number,
  leverages: number[] = [10, 25, 50, 100],
): LiquidationBand[] {
  if (!(markPrice > 0) || !(openInterestUsd > 0) || leverages.length === 0) return [];
  const share = 0.5 / leverages.length;
  return leverages.map((leverage) => ({
    leverage,
    longPrice: round(markPrice * (1 - 1 / leverage), 8),
    shortPrice: round(markPrice * (1 + 1 / leverage), 8),
    longUsd: round(openInterestUsd * share, 2),
    shortUsd: round(openInterestUsd * share, 2),
  }));
}

async function binanceEnrichment(pair: string): Promise<{
  fundingHistory: Array<{ t: number; ratePct: number }>;
  oiHistory: Array<{ t: number; oiUsd: number }>;
  longShortRatio: number | null;
  nextFundingAt: number | null;
  premiumMark: number | null;
  premiumIndex: number | null;
} | null> {
  const b = breaker('derivatives:binance', 2, 300_000);
  if (!b.allow()) return null;

  const base = config.binance.futuresRest;
  const [funding, oi, ratio, premium] = await Promise.allSettled([
    cached(`fut:funding:${pair}`, 300, () =>
      fetchJson<BinanceFunding[]>(`${base}/fapi/v1/fundingRate?symbol=${pair}&limit=30`),
    ),
    cached(`fut:oi:${pair}`, 300, () =>
      fetchJson<BinanceOi[]>(
        `${base}/futures/data/openInterestHist?symbol=${pair}&period=1h&limit=48`,
      ),
    ),
    cached(`fut:ls:${pair}`, 300, () =>
      fetchJson<BinanceRatio[]>(
        `${base}/futures/data/globalLongShortAccountRatio?symbol=${pair}&period=1h&limit=1`,
      ),
    ),
    cached(`fut:premium:${pair}`, 120, () =>
      fetchJson<BinancePremium>(`${base}/fapi/v1/premiumIndex?symbol=${pair}`),
    ),
  ]);

  const anyOk = [funding, oi, ratio, premium].some((r) => r.status === 'fulfilled');
  if (!anyOk) {
    b.failure(new Error('binance futures unreachable'));
    log.debug('derivatives enrichment unavailable', { pair });
    return null;
  }
  b.success();

  const fundingHistory =
    funding.status === 'fulfilled' && Array.isArray(funding.value)
      ? funding.value
          .map((f) => ({ t: Number(f.fundingTime), ratePct: round(Number(f.fundingRate) * 100, 6) }))
          .filter((f) => Number.isFinite(f.t) && Number.isFinite(f.ratePct))
          .sort((a, b2) => a.t - b2.t)
      : [];

  const oiHistory =
    oi.status === 'fulfilled' && Array.isArray(oi.value)
      ? oi.value
          .map((o) => ({ t: Number(o.timestamp), oiUsd: Number(o.sumOpenInterestValue) }))
          .filter((o) => Number.isFinite(o.t) && Number.isFinite(o.oiUsd) && o.oiUsd > 0)
          .sort((a, b2) => a.t - b2.t)
      : [];

  const longShortRatio =
    ratio.status === 'fulfilled' && Array.isArray(ratio.value) && ratio.value.length
      ? nullable(ratio.value[ratio.value.length - 1].longShortRatio)
      : null;

  const premiumData = premium.status === 'fulfilled' ? premium.value : null;

  return {
    fundingHistory,
    oiHistory,
    longShortRatio,
    nextFundingAt:
      premiumData && Number.isFinite(Number(premiumData.nextFundingTime))
        ? Number(premiumData.nextFundingTime)
        : null,
    premiumMark: premiumData ? nullable(premiumData.markPrice) : null,
    premiumIndex: premiumData ? nullable(premiumData.indexPrice) : null,
  };
}

export async function getDerivatives(coinId: string): Promise<Derivatives> {
  const key = `derivatives:${coinId}`;
  return cached(key, 120, async () => {
    const empty: Derivatives = {
      id: coinId,
      symbol: coinId.slice(0, 6).toUpperCase(),
      pair: BINANCE_PAIRS[coinId] ?? null,
      supported: false,
      reason: 'Tidak ada pasar derivatif perpetual yang cocok untuk koin ini.',
      markPrice: 0,
      indexPrice: 0,
      basisPct: 0,
      fundingRatePct: null,
      nextFundingAt: null,
      openInterestUsd: null,
      openInterestChangePct: null,
      volume24hUsd: null,
      longShortRatio: null,
      exchanges: 0,
      topExchanges: [],
      fundingHistory: [],
      oiHistory: [],
      liquidationBands: [],
      source: 'coingecko',
      asOf: Date.now(),
      notes: [],
    };

    let rows: CgDerivative[] = [];
    try {
      const b = breaker('derivatives:coingecko', 3, 120_000);
      if (b.allow()) {
        rows = await cached('derivatives:cg', 120, () =>
          fetchJson<CgDerivative[]>(
            `${cgBase()}/derivatives?include_tickers=unexpired`,
          ),
        );
        if (!Array.isArray(rows) || rows.length === 0) throw new Error('derivatives: empty');
        b.success();
      }
    } catch (err) {
      breaker('derivatives:coingecko').failure(err);
      log.warn('derivatives snapshot failed', {
        coinId,
        error: err instanceof Error ? err.message : String(err),
      });
      return {
        ...empty,
        reason: 'Data derivatif sedang tidak tersedia dari sumber gratis.',
        notes: ['Snapshot derivatif diambil dari CoinGecko; coba lagi sebentar.'],
      };
    }

    const agg = aggregateDerivatives(rows, coinId);
    if (!agg) return empty;

    const pair = BINANCE_PAIRS[coinId] ?? null;
    const enrich = pair ? await binanceEnrichment(pair) : null;

    const notes: string[] = [];
    if (!enrich) {
      notes.push(
        'Riwayat funding/OI dan long-short ratio butuh akses Binance Futures dari server; snapshot tetap dari CoinGecko.',
      );
    } else if (!enrich.oiHistory.length && !enrich.fundingHistory.length) {
      notes.push('Histori Binance Futures kosong; hanya snapshot agregat yang ditampilkan.');
    }

    const markPrice = enrich?.premiumMark ?? agg.markPrice;
    const indexPrice = enrich?.premiumIndex ?? agg.indexPrice;
    const oiHistory = enrich?.oiHistory ?? [];
    const oiChange =
      oiHistory.length >= 2
        ? round((oiHistory[oiHistory.length - 1].oiUsd / oiHistory[0].oiUsd - 1) * 100, 2)
        : null;

    return {
      id: coinId,
      symbol: agg.symbol,
      pair,
      supported: true,
      reason: null,
      markPrice,
      indexPrice,
      basisPct: indexPrice > 0 ? round(((markPrice / indexPrice) - 1) * 100, 4) : agg.basisPct,
      fundingRatePct: agg.fundingRatePct,
      nextFundingAt: enrich?.nextFundingAt ?? null,
      openInterestUsd: agg.openInterestUsd,
      openInterestChangePct: oiChange,
      volume24hUsd: agg.volume24hUsd,
      longShortRatio: enrich?.longShortRatio ?? null,
      exchanges: new Set(agg.exchanges.map((e) => e.market)).size,
      topExchanges: agg.exchanges.slice(0, 8),
      fundingHistory: enrich?.fundingHistory ?? [],
      oiHistory,
      liquidationBands: liquidationBands(markPrice, agg.openInterestUsd),
      source: enrich ? 'coingecko+binance' : 'coingecko',
      asOf: Date.now(),
      notes,
    };
  });
}
