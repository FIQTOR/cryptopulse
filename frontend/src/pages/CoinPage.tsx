import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { Plus, X } from 'lucide-react';
import { Card, ErrorState, Skeleton } from '../components/ui';
import { CoinAvatar } from '../components/CoinAvatar';
import { WatchToggle } from '../components/WatchToggle';
import { PriceChart } from '../components/PriceChart';
import { AnalyticsPanel } from '../components/AnalyticsPanel';
import { AiPanel } from '../components/AiPanel';
import { OrderBookHeatmap } from '../components/OrderBookHeatmap';
import { RecentTrades } from '../components/RecentTrades';
import { DerivativesPanel } from '../components/DerivativesPanel';
import { OnchainPanel } from '../components/OnchainPanel';
import { OrderFlowPanel } from '../components/OrderFlowPanel';
import { BacktestPanel } from '../components/BacktestPanel';
import { MtfTrend } from '../components/MtfTrend';
import { VolumeProfilePanel } from '../components/VolumeProfilePanel';
import { api } from '../lib/api';
import { selectPriceLevels, useSettings, useWatchlist } from '../lib/store';
import { DEFAULT_INDICATORS, type IndicatorConfig } from '../lib/indicatorsConfig';
import type { ChartRange, ChartType } from '../lib/types';
import {
  classForChange,
  formatCompact,
  formatCurrency,
  formatNumber,
  formatPercent,
} from '../lib/format';
import { useOrderBook } from '../hooks/useOrderBook';
import { useTrades } from '../hooks/useTrades';
import { useLivePrices } from '../hooks/useLivePrices';
import { usePriceFlash } from '../hooks/usePriceFlash';
import { convertFromUsd, toUsd, useFxRates } from '../hooks/useFxRates';
import { toBinanceSymbol, BINANCE_SYMBOLS } from '../lib/binanceSymbols';
import { useT, type TranslationKey } from '../lib/i18n';

type Tab =
  | 'chart'
  | 'analytics'
  | 'derivatives'
  | 'onchain'
  | 'flow'
  | 'backtest'
  | 'info'
  | 'news'
  | 'ai';

const VALID_TYPES: ChartType[] = ['area', 'line', 'candle', 'bar'];
const VALID_RANGES: ChartRange[] = ['1', '7', '30', '90', '365', 'max'];
const VALID_TABS: Tab[] = [
  'chart', 'analytics', 'derivatives', 'onchain', 'flow', 'backtest', 'info', 'news', 'ai',
];

const TAB_KEYS: Record<Tab, TranslationKey> = {
  chart: 'coin.chart',
  analytics: 'coin.analytics',
  derivatives: 'coin.derivatives',
  onchain: 'coin.onchain',
  flow: 'coin.flow',
  backtest: 'coin.backtest',
  info: 'coin.info',
  news: 'coin.news',
  ai: 'coin.ai',
};

export function CoinPage() {
  const { id = 'bitcoin' } = useParams();
  const t = useT();
  const currency = useSettings((s) => s.currency);
  const advanced = useSettings((s) => s.mode) === 'advanced';
  const indicatorParams = useSettings((s) => s.indicatorParams);
  const setIndicatorParams = useSettings((s) => s.setIndicatorParams);
  const levelsUsd = useSettings(selectPriceLevels(id));
  const addLevel = useSettings((s) => s.addPriceLevel);
  const removeLevel = useSettings((s) => s.removePriceLevel);
  const rates = useFxRates();
  const [params, setParams] = useSearchParams();
  const [levelInput, setLevelInput] = useState('');
  const [showProfile, setShowProfile] = useState(false);

  const paramType = params.get('type') as ChartType | null;
  const paramRange = params.get('range') as ChartRange | null;
  const paramTab = params.get('tab') as Tab | null;

  const [range, setRangeState] = useState<ChartRange>(
    paramRange && VALID_RANGES.includes(paramRange) ? paramRange : '7',
  );
  const [chartType, setChartTypeState] = useState<ChartType>(
    paramType && VALID_TYPES.includes(paramType) ? paramType : 'area',
  );
  const [indicators, setIndicators] = useState<IndicatorConfig>(DEFAULT_INDICATORS);
  const [tab, setTabState] = useState<Tab>(
    paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'chart',
  );
  const has = useWatchlist((s) => s.has(id));

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  const setRange = (r: ChartRange) => {
    setRangeState(r);
    updateParam('range', r);
  };
  const setChartType = (tv: ChartType) => {
    setChartTypeState(tv);
    updateParam('type', tv);
  };
  const setTab = (tv: Tab) => {
    setTabState(tv);
    updateParam('tab', tv);
  };

  const coinQ = useQuery({
    queryKey: ['coin', id],
    queryFn: ({ signal }) => api.coin(id, { signal }),
  });
  const chartQ = useQuery({
    queryKey: ['chart', id, currency, range],
    queryFn: ({ signal }) => api.chart(id, currency, range, { signal }),
  });
  const needCandles = chartType === 'candle' || chartType === 'bar';
  const candlesQ = useQuery({
    queryKey: ['candles', id, currency, range],
    queryFn: ({ signal }) => api.candles(id, currency, range, { signal }),
    enabled: needCandles,
  });
  const aiQ = useQuery({
    queryKey: ['ai', 'status'],
    queryFn: ({ signal }) => api.aiStatus({ signal }),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const listedOnBinance = Boolean(BINANCE_SYMBOLS[id]);
  const binanceSymbol = toBinanceSymbol(id, coinQ.data?.symbol);
  const liveSymbols = useMemo(
    () => (listedOnBinance && coinQ.data ? [binanceSymbol] : []),
    [listedOnBinance, coinQ.data, binanceSymbol],
  );
  const { ticks } = useLivePrices(liveSymbols);
  const tick = ticks[binanceSymbol.toUpperCase()];
  const flash = usePriceFlash(tick?.price);

  const streamSymbol =
    advanced && (tab === 'chart' || tab === 'flow') && listedOnBinance ? binanceSymbol : null;
  const { book } = useOrderBook(streamSymbol);
  const { trades, paused, togglePause } = useTrades(streamSymbol);

  if (coinQ.isLoading) return <Skeleton className="h-96" />;
  if (coinQ.isError)
    return <ErrorState message={(coinQ.error as Error).message} onRetry={() => coinQ.refetch()} />;

  const c = coinQ.data!;
  const md = c.market_data;
  const cur = currency;
  const rate = rates?.[currency] ?? 1;
  const livePrice = tick ? convertFromUsd(tick.price, currency, rates) : md.current_price[cur];
  const liveChange = tick?.changePercent ?? md.price_change_percentage_24h;

  const tabs: Tab[] = [
    'chart',
    'analytics',
    ...(advanced
      ? (['derivatives', 'onchain', 'flow', 'backtest', 'info', 'news'] as Tab[])
      : (['info'] as Tab[])),
    ...(aiQ.data?.enabled ? (['ai'] as Tab[]) : []),
  ];
  const activeTab: Tab = tabs.includes(tab) ? tab : 'chart';

  const toggleIndicator = (key: keyof IndicatorConfig) =>
    setIndicators((prev) => ({ ...prev, [key]: !prev[key] }));

  const displayLevels = levelsUsd.map((l) => l * rate);

  const addCurrentLevel = () => {
    const last = chartQ.data?.at(-1)?.price;
    if (last) addLevel(id, last / rate);
  };

  const addTypedLevel = () => {
    const value = Number(levelInput);
    if (value > 0) {
      addLevel(id, toUsd(value, currency, rates));
      setLevelInput('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
        <CoinAvatar src={c.image.large} name={c.name} size={40} />
        <div className="flex items-baseline gap-2">
          <h1 className="text-lg font-bold">{c.name}</h1>
          <span className="text-sm uppercase text-slate-500">{c.symbol}</span>
          {advanced && c.market_cap_rank && (
            <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[11px] text-slate-400">
              #{c.market_cap_rank}
            </span>
          )}
        </div>

        <div className="flex items-baseline gap-3">
          <span
            key={flash.key}
            className={clsx(
              'text-2xl font-semibold tabular',
              flash.dir === 'up' && 'flash-up',
              flash.dir === 'down' && 'flash-down',
            )}
          >
            {formatCurrency(livePrice, cur)}
          </span>
          <span className={clsx('tabular text-sm', classForChange(liveChange))}>
            {formatPercent(liveChange)}
          </span>
          {tick && (
            <span className="flex items-center gap-1 text-[11px] text-slate-500">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-up" /> {t('common.live')}
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <WatchToggle id={id} />
          <span className="text-sm text-slate-400">{has ? 'Watching' : 'Watch'}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm sm:grid-cols-4">
        <Stat label={t('coin.high24h')} value={formatCurrency(md.high_24h[cur], cur)} />
        <Stat label={t('coin.low24h')} value={formatCurrency(md.low_24h[cur], cur)} />
        <Stat label={t('coin.volume24h')} value={formatCompact(md.total_volume[cur], cur)} />
        <Stat label={t('common.marketCap')} value={formatCompact(md.market_cap[cur], cur)} />
      </div>

      <div role="tablist" aria-label="Detail koin" className="flex gap-1 overflow-x-auto border-b border-[var(--color-border)]">
        {tabs.map((tv) => (
          <button
            key={tv}
            role="tab"
            aria-selected={activeTab === tv}
            onClick={() => setTab(tv)}
            className={clsx(
              'shrink-0 px-4 py-2 text-sm font-medium transition',
              activeTab === tv
                ? 'border-b-2 border-accent text-accent'
                : 'text-slate-400 hover:text-slate-200',
            )}
          >
            {t(TAB_KEYS[tv])}
          </button>
        ))}
      </div>

      {activeTab === 'chart' && (
        <div className={clsx('grid gap-4', advanced && 'xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]')}>
          <div className="min-w-0 space-y-4">
            {advanced && <MtfTrend coinId={id} />}

            <Card className="min-w-0">
              {chartQ.isLoading ? (
                <Skeleton className="h-[420px]" />
              ) : chartQ.data ? (
                <PriceChart
                  data={chartQ.data}
                  candles={candlesQ.data ?? null}
                  indicators={indicators}
                  onToggleIndicator={toggleIndicator}
                  range={range}
                  onRangeChange={setRange}
                  chartType={chartType}
                  onChartTypeChange={setChartType}
                  params={indicatorParams}
                  onParamsChange={advanced ? setIndicatorParams : undefined}
                  priceLevels={displayLevels}
                  compact={!advanced}
                />
              ) : (
                <ErrorState
                  message={(chartQ.error as Error | null)?.message ?? 'Gagal memuat grafik'}
                  onRetry={() => chartQ.refetch()}
                />
              )}
            </Card>

            {advanced && (
              <Card>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{t('coin.priceLevels')}</span>
                  <button type="button" onClick={addCurrentLevel} className="flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-xs hover:text-accent">
                    <Plus size={12} /> {t('coin.addLevel')} (now)
                  </button>
                  <div className="ml-auto flex gap-1">
                    <input
                      type="number"
                      step="any"
                      value={levelInput}
                      onChange={(e) => setLevelInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && addTypedLevel()}
                      placeholder={currency.toUpperCase()}
                      className="input w-28 py-1 text-xs"
                      aria-label={t('coin.addLevel')}
                    />
                    <button type="button" onClick={addTypedLevel} className="rounded border border-[var(--color-border)] px-2 text-xs hover:text-accent">
                      <Plus size={12} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowProfile((v) => !v)}
                    className={clsx('rounded border px-2 py-1 text-xs', showProfile ? 'border-accent text-accent' : 'border-[var(--color-border)] text-slate-400')}
                  >
                    {t('coin.volumeProfile')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {displayLevels.length === 0 && <span className="text-xs text-slate-500">—</span>}
                  {displayLevels.map((l, i) => (
                    <span key={`${l}-${i}`} className="flex items-center gap-1 rounded bg-[var(--color-surface-2)] px-2 py-0.5 text-xs tabular">
                      {formatCurrency(l, currency)}
                      <button type="button" onClick={() => removeLevel(id, levelsUsd[i])} aria-label="Remove level" className="text-slate-500 hover:text-down">
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              </Card>
            )}

            {advanced && showProfile && chartQ.data && (
              <VolumeProfilePanel points={chartQ.data} currency={currency} rate={rate} />
            )}
          </div>

          {advanced && (
            <div className="min-w-0 space-y-4">
              {listedOnBinance ? (
                <>
                  <Card>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs uppercase text-slate-500">{t('coin.orderBook')}</span>
                      <span className="text-xs text-slate-500">{binanceSymbol}</span>
                    </div>
                    <OrderBookHeatmap book={book} currency={cur} rate={rate} levels={10} />
                  </Card>
                  <Card>
                    <RecentTrades trades={trades} currency={cur} rate={rate} paused={paused} onTogglePause={togglePause} />
                  </Card>
                </>
              ) : (
                <Card className="text-center text-sm text-slate-500">{t('coin.notAvailable')}</Card>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'analytics' && (
        <Card>
          <AnalyticsPanel coinId={id} currency={cur} compact={!advanced} />
        </Card>
      )}

      {activeTab === 'derivatives' && <DerivativesPanel coinId={id} />}
      {activeTab === 'onchain' && <OnchainPanel coinId={id} days={range} />}
      {activeTab === 'flow' && (
        <OrderFlowPanel symbol={listedOnBinance ? binanceSymbol : null} currency={cur} rate={rate} book={book} />
      )}
      {activeTab === 'backtest' && (
        <Card>
          <BacktestPanel coinId={id} days={range === '1' ? '30' : range} />
        </Card>
      )}

      {activeTab === 'info' && (
        <div className="space-y-4">
          <Card>
            <div className="mb-3 font-semibold">Market Stats</div>
            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <Stat label="All-Time High" value={formatCurrency(md.ath[cur], cur)} />
              <Stat label={t('common.change7d')} value={formatPercent(md.price_change_percentage_7d)} accent={md.price_change_percentage_7d} />
              {advanced && (
                <Stat label={t('common.change30d')} value={formatPercent(md.price_change_percentage_30d)} accent={md.price_change_percentage_30d} />
              )}
              <Stat label={t('common.change24h')} value={formatPercent(md.price_change_percentage_24h)} accent={md.price_change_percentage_24h} />
              <Stat label="Circulating Supply" value={`${formatNumber(md.circulating_supply)} ${c.symbol.toUpperCase()}`} />
              <Stat label="Total Supply" value={md.total_supply ? formatNumber(md.total_supply) : '—'} />
              {advanced && (
                <>
                  <Stat label="Max Supply" value={md.max_supply ? formatNumber(md.max_supply) : '∞'} />
                  <Stat label="24h Range" value={`${formatCurrency(md.low_24h[cur], cur)} – ${formatCurrency(md.high_24h[cur], cur)}`} />
                </>
              )}
            </div>
          </Card>
          {c.description?.en && (
            <Card>
              <div className="mb-2 font-semibold">{t('coin.about')} {c.name}</div>
              <p className={clsx('text-sm leading-relaxed text-slate-400', !advanced && 'line-clamp-6')}>
                {c.description.en}
              </p>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'news' && <CoinNews name={c.name} symbol={c.symbol} />}
      {activeTab === 'ai' && <AiPanel coinId={id} currency={cur} compact={!advanced} />}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: number | null }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-slate-500">{label}</span>
      <span className={clsx('tabular font-medium', accent != null && (accent >= 0 ? 'text-up' : 'text-down'))}>
        {value}
      </span>
    </div>
  );
}

function CoinNews({ name, symbol }: { name: string; symbol: string }) {
  const newsQ = useQuery({
    queryKey: ['news'],
    queryFn: ({ signal }) => api.news({ signal }),
  });
  const terms = [name.toLowerCase(), symbol.toLowerCase()];
  const filtered = (newsQ.data ?? []).filter((n) =>
    terms.some((term) => `${n.title} ${n.body}`.toLowerCase().includes(term)),
  );
  const items = filtered.length ? filtered : (newsQ.data ?? []);

  if (newsQ.isLoading) return <Skeleton className="h-64" />;
  return (
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {items.slice(0, 9).map((n) => {
        const label = n.sentiment?.label ?? 'neutral';
        return (
          <a key={n.id} href={n.url} target="_blank" rel="noreferrer" className="group">
            <Card className="flex h-full flex-col gap-2 p-4 transition group-hover:border-[var(--color-accent)]">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="text-accent">{n.source}</span>
                <span className={clsx('rounded border px-1.5 py-0.5 text-[10px] uppercase',
                  label === 'bullish' ? 'border-up/40 text-up' : label === 'bearish' ? 'border-down/40 text-down' : 'border-[var(--color-border)] text-slate-400')}>
                  {label}
                </span>
              </div>
              <h3 className="font-medium leading-snug group-hover:text-accent">{n.title}</h3>
              <p className="line-clamp-3 text-sm text-slate-400">{n.body}</p>
            </Card>
          </a>
        );
      })}
    </div>
  );
}
