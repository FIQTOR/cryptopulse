import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useSettings } from '../lib/store';
import { useFxRates } from '../hooks/useFxRates';
import { Card, ErrorState, Skeleton } from './ui';
import { formatCompact, formatCurrency, formatPercent } from '../lib/format';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';

const dateTick = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function DerivativesPanel({ coinId }: { coinId: string }) {
  const currency = useSettings((s) => s.currency);
  const t = useT();
  const rates = useFxRates();
  const rate = rates?.[currency] ?? 1;

  const q = useQuery({
    queryKey: ['derivatives', coinId],
    queryFn: ({ signal }) => api.derivatives(coinId, { signal }),
    staleTime: 60_000,
  });

  if (q.isLoading) return <Skeleton className="h-72" />;
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return null;
  const d = q.data;

  if (!d.supported) {
    return (
      <Card className="py-8 text-center text-sm text-slate-500">
        {d.reason ?? t('coin.notAvailable')}
      </Card>
    );
  }

  const longPct =
    d.longShortRatio && d.longShortRatio > 0
      ? (d.longShortRatio / (1 + d.longShortRatio)) * 100
      : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Metric label={t('coin.funding')} value={d.fundingRatePct == null ? '—' : `${d.fundingRatePct.toFixed(4)}%`} accent={d.fundingRatePct != null && d.fundingRatePct >= 0 ? 'up' : 'down'} sub={d.nextFundingAt ? `${t('coin.nextFunding')}: ${new Date(d.nextFundingAt).toLocaleTimeString()}` : undefined} />
        <Metric label={t('coin.openInterest')} value={d.openInterestUsd == null ? '—' : formatCompact(d.openInterestUsd * rate, currency)} sub={d.openInterestChangePct == null ? undefined : formatPercent(d.openInterestChangePct)} />
        <Metric label={t('coin.basis')} value={formatPercent(d.basisPct)} accent={d.basisPct >= 0 ? 'up' : 'down'} />
        <Metric label={t('coin.mark')} value={formatCurrency(d.markPrice * rate, currency)} sub={`Index ${formatCurrency(d.indexPrice * rate, currency)}`} />
        <Metric label={t('coin.volume24h')} value={d.volume24hUsd == null ? '—' : formatCompact(d.volume24hUsd * rate, currency)} sub={`${d.exchanges} ${t('coin.exchanges').toLowerCase()}`} />
        <Metric
          label={t('coin.longShort')}
          value={d.longShortRatio == null ? '—' : d.longShortRatio.toFixed(2)}
          sub={longPct == null ? undefined : `Long ${longPct.toFixed(0)}% / Short ${(100 - longPct).toFixed(0)}%`}
        />
      </div>

      {longPct != null && (
        <Card>
          <div className="mb-1 flex justify-between text-xs text-slate-400">
            <span className="text-up">Long {longPct.toFixed(1)}%</span>
            <span className="text-down">Short {(100 - longPct).toFixed(1)}%</span>
          </div>
          <div className="flex h-2 overflow-hidden rounded bg-down/40">
            <div className="bg-up" style={{ width: `${longPct}%` }} />
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-2 text-sm font-semibold">{t('coin.fundingHistory')}</div>
          {d.fundingHistory.length > 2 ? (
            <ResponsiveContainer width="100%" height={170}>
              <LineChart data={d.fundingHistory}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="t" tickFormatter={dateTick} fontSize={11} stroke="#64748b" />
                <YAxis fontSize={11} stroke="#64748b" tickFormatter={(v: number) => `${v.toFixed(3)}%`} width={54} />
                <Tooltip
                  formatter={(v: number) => `${Number(v).toFixed(4)}%`}
                  labelFormatter={(v: number) => new Date(Number(v)).toLocaleString()}
                  contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }}
                />
                <Line type="monotone" dataKey="ratePct" stroke="#22d3ee" dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">{d.notes[0] ?? t('coin.notAvailable')}</p>
          )}
        </Card>

        <Card>
          <div className="mb-2 text-sm font-semibold">{t('coin.oiHistory')}</div>
          {d.oiHistory.length > 2 ? (
            <ResponsiveContainer width="100%" height={170}>
              <AreaChart data={d.oiHistory}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="t" tickFormatter={dateTick} fontSize={11} stroke="#64748b" />
                <YAxis fontSize={11} stroke="#64748b" tickFormatter={(v: number) => formatCompact(v * rate, currency)} width={60} />
                <Tooltip
                  formatter={(v: number) => formatCompact(Number(v) * rate, currency)}
                  labelFormatter={(v: number) => new Date(Number(v)).toLocaleString()}
                  contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }}
                />
                <Area type="monotone" dataKey="oiUsd" stroke="#a78bfa" fill="rgba(167,139,250,0.18)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">{d.notes[0] ?? t('coin.notAvailable')}</p>
          )}
        </Card>
      </div>

      <Card className="overflow-x-auto p-0">
        <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm font-semibold">
          {t('coin.liqBands')}
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500">
            <tr className="border-b border-[var(--color-border)]">
              <th className="px-3 py-2 font-normal">Leverage</th>
              <th className="px-3 py-2 text-right font-normal">Long liq.</th>
              <th className="px-3 py-2 text-right font-normal">Short liq.</th>
              <th className="px-3 py-2 text-right font-normal">Est. side OI</th>
            </tr>
          </thead>
          <tbody>
            {d.liquidationBands.map((b) => (
              <tr key={b.leverage} className="border-b border-[var(--color-border)]/50">
                <td className="px-3 py-2">{b.leverage}×</td>
                <td className="px-3 py-2 text-right text-down tabular">{formatCurrency(b.longPrice * rate, currency)}</td>
                <td className="px-3 py-2 text-right text-up tabular">{formatCurrency(b.shortPrice * rate, currency)}</td>
                <td className="px-3 py-2 text-right tabular">{formatCompact(b.longUsd * rate, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-4 py-2 text-[11px] text-slate-500">{t('coin.estimate')}</p>
      </Card>

      {d.topExchanges.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm font-semibold">Top exchanges</div>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr className="border-b border-[var(--color-border)]">
                <th className="px-3 py-2 font-normal">Market</th>
                <th className="px-3 py-2 text-right font-normal">Funding</th>
                <th className="px-3 py-2 text-right font-normal">OI</th>
                <th className="px-3 py-2 text-right font-normal">Basis</th>
              </tr>
            </thead>
            <tbody>
              {d.topExchanges.map((e) => (
                <tr key={`${e.market}-${e.symbol}`} className="border-b border-[var(--color-border)]/50">
                  <td className="px-3 py-2">{e.market}</td>
                  <td className={clsx('px-3 py-2 text-right tabular', (e.fundingRatePct ?? 0) >= 0 ? 'text-up' : 'text-down')}>
                    {e.fundingRatePct == null ? '—' : `${e.fundingRatePct.toFixed(4)}%`}
                  </td>
                  <td className="px-3 py-2 text-right tabular">{formatCompact(e.openInterestUsd * rate, currency)}</td>
                  <td className="px-3 py-2 text-right tabular">{e.basisPct == null ? '—' : `${e.basisPct.toFixed(3)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="text-[11px] text-slate-500">
        {d.notes.map((n) => <div key={n}>{n}</div>)}
        <div>Source: {d.source} · {new Date(d.asOf).toLocaleString()}</div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: 'up' | 'down';
}) {
  return (
    <Card>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className={clsx('mt-1 text-lg font-semibold tabular', accent === 'up' && 'text-up', accent === 'down' && 'text-down')}>
        {value}
      </div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-slate-500">{sub}</div>}
    </Card>
  );
}
