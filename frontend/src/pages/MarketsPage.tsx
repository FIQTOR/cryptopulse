import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Flame, Info, Share2, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { useSettings } from '../lib/store';
import { Card, ErrorState, Skeleton } from '../components/ui';
import { classForChange, formatCompact, formatNumber, formatPercent } from '../lib/format';
import { CoinTable } from '../components/CoinTable';
import { CoinAvatar } from '../components/CoinAvatar';
import { Gauge } from '../components/Gauge';
import { CoinChartCard } from '../components/CoinChartCard';
import { HotNews } from '../components/HotNews';
import { AiPanel } from '../components/AiPanel';
import { MarketContextPanel } from '../components/MarketContextPanel';
import { ScreenerPanel } from '../components/ScreenerPanel';
import { shareLink } from '../lib/export';
import { useT } from '../lib/i18n';
import type { MarketCoin } from '../lib/types';
import { clsx } from 'clsx';

function MoversCard({
  title,
  coins,
  tone,
}: {
  title: string;
  coins: MarketCoin[];
  tone: 'up' | 'down';
}) {
  const Icon = tone === 'up' ? TrendingUp : TrendingDown;
  return (
    <Card className="flex flex-col justify-between p-0">
      <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-2.5">
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-300">
          <Icon size={14} className={tone === 'up' ? 'text-up' : 'text-down'} aria-hidden />
          {title}
        </span>
      </div>
      {coins.length === 0 ? (
        <div className="px-4 py-4 text-sm text-slate-500">—</div>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]/50">
          {coins.map((c, idx) => (
            <li key={c.id}>
              <Link
                to={`/coin/${c.id}`}
                className="flex items-center gap-2 px-4 py-2 text-xs transition hover:bg-[var(--color-surface-2)]/70"
              >
                <span className="w-3 text-slate-500 tabular">{idx + 1}</span>
                <CoinAvatar src={c.image} name={c.name} size={18} />
                <span className="truncate font-semibold">{c.name}</span>
                <span className="shrink-0 uppercase text-slate-500">{c.symbol}</span>
                <span
                  className={clsx(
                    'ml-auto shrink-0 font-semibold tabular',
                    tone === 'up' ? 'text-up' : 'text-down',
                  )}
                >
                  {formatPercent(c.price_change_percentage_24h)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function MarketsPage() {
  const t = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const currency = useSettings((s) => s.currency);
  const advanced = useSettings((s) => s.mode) === 'advanced';
  const perPage = 100;
  const rawPage = Number(searchParams.get('page') ?? '1');
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.min(100, Math.floor(rawPage))) : 1;

  const setPage = (next: number) => {
    const clamped = Math.max(1, Math.min(100, next));
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (clamped <= 1) p.delete('page');
        else p.set('page', String(clamped));
        return p;
      },
      { replace: true },
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const globalQ = useQuery({
    queryKey: ['global', currency],
    queryFn: ({ signal }) => api.global(currency, { signal }),
    refetchInterval: 60_000,
  });
  const marketsQ = useQuery({
    queryKey: ['markets', currency, perPage, page],
    queryFn: ({ signal }) => api.markets(currency, perPage, page, { signal }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const fngQ = useQuery({
    queryKey: ['fng'],
    queryFn: ({ signal }) => api.fearGreed({ signal }),
    refetchInterval: 300_000,
  });
  const contextQ = useQuery({
    queryKey: ['market-context', currency],
    queryFn: ({ signal }) => api.marketContext(currency, { signal }),
    staleTime: 5 * 60_000,
  });

  const coins = marketsQ.data ?? [];
  const movers = coins.filter((c) => c.price_change_percentage_24h !== null);
  const gainers = [...movers]
    .sort((a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0))
    .slice(0, 3);
  const losers = [...movers]
    .sort((a, b) => (a.price_change_percentage_24h ?? 0) - (b.price_change_percentage_24h ?? 0))
    .slice(0, 3);
  const breadth = {
    up: movers.filter((c) => (c.price_change_percentage_24h ?? 0) > 0).length,
    total: movers.length,
  };
  const upPct = breadth.total ? (breadth.up / breadth.total) * 100 : 0;

  return (
    <div className="space-y-6">
      {/* CMC-style Page Header */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('markets.title')}</h1>
          <p className="mt-1 text-sm text-slate-400">
            {globalQ.data ? (
              <>
                {t('markets.globalCap')}:{' '}
                <span className="font-semibold text-slate-200 tabular">
                  {formatCompact(globalQ.data.totalMarketCap, currency)}
                </span>{' '}
                <span className={clsx('font-semibold tabular', classForChange(globalQ.data.marketCapChange24h))}>
                  ({formatPercent(globalQ.data.marketCapChange24h)})
                </span>{' '}
                · {t('markets.subtitle')}
              </>
            ) : (
              `${currency.toUpperCase()} · ${t('markets.subtitle')}`
            )}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            to="/compare"
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-semibold text-accent transition hover:border-accent/60"
          >
            {t('markets.compareCta')} →
          </Link>
          <button
            type="button"
            onClick={() => void shareLink(location.href, 'CryptoPulse')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:text-accent"
          >
            <Share2 size={12} /> {t('common.share')}
          </button>
        </div>
      </section>

      {!advanced && (
        <Card className="border-accent/30 bg-accent/5">
          <div className="flex items-start gap-2">
            <Info size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
            <div>
              <div className="text-sm font-semibold">{t('onboarding.title')}</div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-slate-400">
                <li>{t('onboarding.step1')}</li>
                <li>{t('onboarding.step2')}</li>
                <li>{t('onboarding.step3')}</li>
              </ol>
            </div>
          </div>
        </Card>
      )}

      {/* CMC-style 5-card Highlights Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {globalQ.isLoading ? (
          <Skeleton className="h-36" />
        ) : globalQ.data ? (
          <Card className="flex flex-col justify-between gap-2.5 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  {t('markets.globalCap')}
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="text-xl font-bold tabular">
                    {formatCompact(globalQ.data.totalMarketCap, currency)}
                  </span>
                  <span className={clsx('text-xs font-semibold tabular', classForChange(globalQ.data.marketCapChange24h))}>
                    {formatPercent(globalQ.data.marketCapChange24h)}
                  </span>
                </div>
              </div>
              <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px] font-medium text-slate-400 tabular">
                {globalQ.data.activeCryptocurrencies.toLocaleString()} coins
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[var(--color-border)]/70 pt-2 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">{t('markets.volume24h')}</div>
                <div className="font-semibold tabular">{formatCompact(globalQ.data.totalVolume, currency)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">{t('markets.btcDominance')}</div>
                <div className="font-semibold tabular">
                  {formatNumber(globalQ.data.btcDominance, 1)}% · ETH {formatNumber(globalQ.data.ethDominance, 1)}%
                </div>
              </div>
            </div>

            {breadth.total > 0 && (
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                  <span>{t('markets.breadth')}</span>
                  <span className="font-medium tabular">
                    {breadth.up}/{breadth.total} up ({formatNumber(upPct, 0)}%)
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-down/30">
                  <div className="h-full rounded-full bg-up" style={{ width: `${upPct}%` }} />
                </div>
              </div>
            )}
          </Card>
        ) : null}

        {contextQ.data ? (
          <Card className="flex flex-col justify-between gap-2.5 p-3.5">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                {t('markets.altseason')}
              </div>
              <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {contextQ.data.altseasonLabel}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <span className="text-xl font-bold tabular">
                  {formatNumber(contextQ.data.altseasonIndex, 0)}
                </span>
                <span className="text-xs text-slate-500">/ 100</span>
              </div>
              <span className="text-[11px] text-slate-400 tabular">
                Vol 30d: {formatNumber(contextQ.data.btcVolatility30d, 1)}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[var(--color-border)]/70 pt-2 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">BTC (30d)</div>
                <div className={clsx('font-semibold tabular', classForChange(contextQ.data.btcReturn30d))}>
                  {formatPercent(contextQ.data.btcReturn30d)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Alts (30d)</div>
                <div className={clsx('font-semibold tabular', classForChange(contextQ.data.altReturn30d))}>
                  {formatPercent(contextQ.data.altReturn30d)}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[10px] text-slate-500">
                <span>Bitcoin</span>
                <span>Altcoin</span>
              </div>
              <div className="relative h-1.5 overflow-hidden rounded-full bg-gradient-to-r from-amber-500 via-slate-400 to-accent">
                <div
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--color-bg)] bg-white shadow"
                  style={{ left: `${Math.min(100, Math.max(0, contextQ.data.altseasonIndex))}%` }}
                />
              </div>
            </div>
          </Card>
        ) : contextQ.isLoading ? (
          <Skeleton className="h-36" />
        ) : null}

        {fngQ.data ? (
          <Card className="flex flex-col justify-between gap-2.5 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <Flame size={13} className="text-accent" aria-hidden />
                {t('markets.fearGreed')}
              </div>
              <span className="rounded bg-[var(--color-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {fngQ.data.classification}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-2xl font-bold tabular">{fngQ.data.value}</div>
                <div className="text-[11px] text-slate-500">Index / 100</div>
              </div>
              <Gauge value={fngQ.data.value} />
            </div>

            <div className="flex justify-between border-t border-[var(--color-border)]/70 pt-2 text-[10px] text-slate-500">
              <span>0 · Extreme Fear</span>
              <span>50 · Neutral</span>
              <span>100 · Greed</span>
            </div>
          </Card>
        ) : fngQ.isLoading ? (
          <Skeleton className="h-36" />
        ) : null}

        <MoversCard title={t('markets.gainers')} coins={gainers} tone="up" />
        <MoversCard title={t('markets.losers')} coins={losers} tone="down" />
      </section>

      {/* Main CMC Coin Table / Screener front and center */}
      <section className="min-w-0">
        {marketsQ.isError && (
          <ErrorState message={(marketsQ.error as Error).message} onRetry={() => marketsQ.refetch()} />
        )}
        {marketsQ.isLoading && <Skeleton className="h-96" />}
        {marketsQ.data &&
          (advanced ? (
            <ScreenerPanel
              coins={marketsQ.data}
              currency={currency}
              pagination={{
                page,
                perPage,
                totalItems: globalQ.data?.activeCryptocurrencies,
                hasMore: marketsQ.data.length === perPage && page < 100,
                onPageChange: setPage,
              }}
            />
          ) : (
            <CoinTable
              coins={marketsQ.data}
              currency={currency}
              title={t('markets.topCoins')}
              live
              advanced={false}
              pagination={{
                page,
                perPage,
                totalItems: globalQ.data?.activeCryptocurrencies,
                hasMore: marketsQ.data.length === perPage && page < 100,
                onPageChange: setPage,
              }}
            />
          ))}
      </section>

      {/* Secondary analytics, BTC chart & news */}
      <section className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold">Bitcoin (BTC)</h2>
                <p className="text-xs text-slate-500">Live price & technical chart</p>
              </div>
              <Link to="/coin/bitcoin" className="text-xs font-semibold text-accent hover:underline">
                Full analytics →
              </Link>
            </div>
            <CoinChartCard coinId="bitcoin" height={advanced ? 340 : 280} />
          </Card>

          <AiPanel variant="brief" currency={currency} compact={!advanced} />
          {advanced && <MarketContextPanel />}
        </div>

        <div className="min-w-0">
          <HotNews limit={advanced ? 8 : 5} />
        </div>
      </section>
    </div>
  );
}
