import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Info, Share2 } from 'lucide-react';
import { api } from '../lib/api';
import { useSettings } from '../lib/store';
import { Card, ErrorState, Skeleton, Stat } from '../components/ui';
import { formatCompact, formatNumber, formatPercent } from '../lib/format';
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

function MoversCard({ title, coins, tone }: { title: string; coins: MarketCoin[]; tone: 'up' | 'down' }) {
  return (
    <Card className="p-0">
      <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm font-semibold">{title}</div>
      {coins.length === 0 ? (
        <div className="px-4 py-4 text-sm text-slate-500">—</div>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]/60">
          {coins.map((c) => (
            <li key={c.id}>
              <Link to={`/coin/${c.id}`} className="flex items-center gap-2 px-4 py-2 transition hover:bg-[var(--color-surface-2)]">
                <CoinAvatar src={c.image} name={c.name} size={20} />
                <span className="truncate text-sm">{c.name}</span>
                <span className="ml-auto shrink-0 text-xs uppercase text-slate-500">{c.symbol}</span>
                <span className={clsx('w-16 shrink-0 text-right text-sm tabular', tone === 'up' ? 'text-up' : 'text-down')}>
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
  const currency = useSettings((s) => s.currency);
  const advanced = useSettings((s) => s.mode) === 'advanced';
  const perPage = advanced ? 250 : 10;

  const globalQ = useQuery({
    queryKey: ['global', currency],
    queryFn: ({ signal }) => api.global(currency, { signal }),
    refetchInterval: 60_000,
  });
  const marketsQ = useQuery({
    queryKey: ['markets', currency, perPage],
    queryFn: ({ signal }) => api.markets(currency, perPage, 1, { signal }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const fngQ = useQuery({
    queryKey: ['fng'],
    queryFn: ({ signal }) => api.fearGreed({ signal }),
    refetchInterval: 300_000,
  });

  const coins = marketsQ.data ?? [];
  const movers = coins.filter((c) => c.price_change_percentage_24h !== null);
  const gainers = [...movers]
    .sort((a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0))
    .slice(0, 5);
  const losers = [...movers]
    .sort((a, b) => (a.price_change_percentage_24h ?? 0) - (b.price_change_percentage_24h ?? 0))
    .slice(0, 5);
  const breadth = {
    up: movers.filter((c) => (c.price_change_percentage_24h ?? 0) > 0).length,
    total: movers.length,
  };
  const upPct = breadth.total ? (breadth.up / breadth.total) * 100 : 0;

  return (
    <div className="space-y-6">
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

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">Bitcoin (BTC)</h1>
            <p className="text-xs text-slate-500">
              {currency.toUpperCase()} · {t('markets.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/compare" className="text-sm text-accent hover:underline">
              {t('markets.compareCta')} →
            </Link>
            <button
              type="button"
              onClick={() => void shareLink(location.href, 'CryptoPulse')}
              className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs text-slate-400 hover:text-accent"
            >
              <Share2 size={12} /> {t('common.share')}
            </button>
          </div>
        </div>
        <CoinChartCard coinId="bitcoin" height={advanced ? 340 : 300} />
      </section>

      <section className="flex flex-wrap gap-3">
        {globalQ.isLoading && <Skeleton className="h-24 flex-1" />}
        {globalQ.data && (
          <>
            <Stat label={t('markets.globalCap')} value={formatCompact(globalQ.data.totalMarketCap, currency)} sub={formatPercent(globalQ.data.marketCapChange24h)} accent={globalQ.data.marketCapChange24h >= 0 ? 'up' : 'down'} />
            <Stat label={t('markets.volume24h')} value={formatCompact(globalQ.data.totalVolume, currency)} />
            <Stat label={t('markets.btcDominance')} value={`${formatNumber(globalQ.data.btcDominance, 1)}%`} />
            {advanced && <Stat label={t('markets.ethDominance')} value={`${formatNumber(globalQ.data.ethDominance, 1)}%`} />}
            {advanced && <Stat label="Coins" value={globalQ.data.activeCryptocurrencies.toLocaleString()} />}
            {advanced && breadth.total > 0 && (
              <Card className="min-w-[150px] flex-1">
                <div className="text-xs uppercase tracking-wide text-slate-400">{t('markets.breadth')}</div>
                <div className="mt-1 text-xl font-semibold tabular">{breadth.up}/{breadth.total}</div>
                <div className="mt-2 h-1.5 overflow-hidden rounded bg-down/30">
                  <div className="h-full rounded bg-up" style={{ width: `${upPct}%` }} />
                </div>
              </Card>
            )}
          </>
        )}
        {fngQ.data && (
          <Card className="flex min-w-[180px] flex-1 items-center gap-4">
            <Gauge value={fngQ.data.value} />
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-400">{t('markets.fearGreed')}</div>
              <div className="text-lg font-semibold">{fngQ.data.value}</div>
              <div className="text-sm text-slate-400">{fngQ.data.classification}</div>
            </div>
          </Card>
        )}
      </section>

      <AiPanel variant="brief" currency={currency} compact={!advanced} />

      {advanced && <MarketContextPanel />}

      {advanced && (
        <section className="grid gap-4 md:grid-cols-2">
          <MoversCard title={t('markets.gainers')} coins={gainers} tone="up" />
          <MoversCard title={t('markets.losers')} coins={losers} tone="down" />
        </section>
      )}

      <section className={clsx('grid gap-6', advanced && 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <div className="min-w-0">
          {marketsQ.isError && (
            <ErrorState message={(marketsQ.error as Error).message} onRetry={() => marketsQ.refetch()} />
          )}
          {marketsQ.isLoading && <Skeleton className="h-96" />}
          {marketsQ.data &&
            (advanced ? (
              <ScreenerPanel coins={marketsQ.data} currency={currency} />
            ) : (
              <CoinTable
                coins={marketsQ.data}
                currency={currency}
                title={`${t('markets.topCoins')} (10)`}
                live
                advanced={false}
              />
            ))}
        </div>
        <div className="min-w-0">
          <HotNews limit={advanced ? 7 : 4} />
        </div>
      </section>
    </div>
  );
}
