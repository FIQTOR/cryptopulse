import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { api } from '../lib/api';
import { useSettings } from '../lib/store';
import { Card, Skeleton } from './ui';
import { formatCompact, formatNumber, formatPercent } from '../lib/format';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';

export function MarketContextPanel() {
  const currency = useSettings((s) => s.currency);
  const t = useT();

  const contextQ = useQuery({
    queryKey: ['market-context', currency],
    queryFn: ({ signal }) => api.marketContext(currency, { signal }),
    staleTime: 5 * 60_000,
  });
  const globalQ = useQuery({
    queryKey: ['onchain-global'],
    queryFn: ({ signal }) => api.onchainGlobal({ signal }),
    staleTime: 30 * 60_000,
  });

  if (contextQ.isLoading) return <Skeleton className="h-40" />;
  if (!contextQ.data) return null;
  const c = contextQ.data;
  const g = globalQ.data;

  return (
    <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <Card>
        <div className="text-xs uppercase tracking-wide text-slate-400">{t('markets.altseason')}</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tabular">{formatNumber(c.altseasonIndex, 1)}</span>
          <span className="text-sm text-slate-400">/ 100</span>
          <span
            className={clsx(
              'ml-auto rounded px-1.5 py-0.5 text-xs',
              c.altseasonIndex > 75
                ? 'bg-up/15 text-up'
                : c.altseasonIndex < 25
                  ? 'bg-down/15 text-down'
                  : 'bg-[var(--color-surface-2)] text-slate-300',
            )}
          >
            {c.altseasonLabel}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded bg-down/30">
          <div className="h-full rounded bg-up" style={{ width: `${c.altseasonIndex}%` }} />
        </div>
        <div className="mt-2 text-xs text-slate-500">
          BTC {formatPercent(c.btcReturn30d)} · Alts {formatPercent(c.altReturn30d)} (30d)
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between text-xs uppercase tracking-wide text-slate-400">
          <span>{t('markets.btcDominance')}</span>
          <span className={clsx(c.dominanceChange30d != null && c.dominanceChange30d >= 0 ? 'text-up' : 'text-down')}>
            {c.dominanceChange30d == null ? '—' : `${c.dominanceChange30d >= 0 ? '+' : ''}${c.dominanceChange30d} pp`}
          </span>
        </div>
        <div className="mt-1 text-2xl font-semibold tabular">{formatNumber(c.btcDominance, 1)}%</div>
        <div className="mt-2 h-10">
          {c.btcDominanceHistory.length > 2 && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={c.btcDominanceHistory}>
                <Area type="monotone" dataKey="value" stroke="#f59e0b" fill="rgba(245,158,11,0.18)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="mt-1 text-xs text-slate-500">
          {t('markets.btcVol')}: {formatNumber(c.btcVolatility30d, 1)}%
        </div>
      </Card>

      <Card>
        <div className="text-xs uppercase tracking-wide text-slate-400">{t('markets.totalMcap')}</div>
        <div className="mt-1 text-2xl font-semibold tabular">{formatCompact(c.totalMarketCap, currency)}</div>
        <div className="mt-2 h-12">
          {c.totalMarketCapHistory.length > 2 && (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={c.totalMarketCapHistory}>
                <Area type="monotone" dataKey="value" stroke="#22d3ee" fill="rgba(34,211,238,0.16)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="mt-1 text-xs text-slate-500">
          {c.breadth30d.up}/{c.breadth30d.total} naik 30h
        </div>
      </Card>

      <Card>
        <div className="text-xs uppercase tracking-wide text-slate-400">{t('markets.onchain')}</div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-sm text-slate-400">{t('markets.defiTvl')}</span>
          <span className="font-semibold tabular">{g ? formatCompact(g.defiTvlUsd, currency) : '—'}</span>
        </div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-sm text-slate-400">{t('markets.stablecoins')}</span>
          <span className="font-semibold tabular">{g ? formatCompact(g.stablecoinUsd, currency) : '—'}</span>
        </div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-sm text-slate-400">Chains</span>
          <span className="font-semibold tabular">{g ? g.chains : '—'}</span>
        </div>
        <div className="mt-2 truncate text-xs text-slate-500">{c.source}</div>
      </Card>

      {c.topOutperformers.length > 0 && (
        <Card className="md:col-span-2 xl:col-span-4">
          <div className="mb-2 text-xs uppercase tracking-wide text-slate-400">
            Top outperformers vs BTC (30d)
          </div>
          <div className="flex flex-wrap gap-2">
            {c.topOutperformers.map((coin) => (
              <a
                key={coin.id}
                href={`/coin/${coin.id}`}
                className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm hover:border-accent"
              >
                <span className="font-medium">{coin.symbol}</span>
                <span className="text-slate-500">{coin.name}</span>
                <span className="text-up tabular">{formatPercent(coin.change30d)}</span>
              </a>
            ))}
          </div>
          {c.notes.length > 0 && (
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{c.notes.join(' ')}</p>
          )}
        </Card>
      )}
    </section>
  );
}
