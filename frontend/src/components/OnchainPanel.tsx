import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { api } from '../lib/api';
import { useSettings } from '../lib/store';
import { Card, ErrorState, Skeleton } from './ui';
import { formatCompact, formatNumber, formatPercent } from '../lib/format';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';

function pretty(value: number, unit: string, currency: 'usd' | 'idr' | 'eur'): string {
  const u = unit.toLowerCase();
  if (u.includes('usd')) return formatCompact(value, currency);
  if (u.includes('hash')) return `${formatNumber(value / 1e18, 2)} EH/s`;
  if (u.includes('byte')) return `${formatNumber(value / 1e6, 0)} MB`;
  if (u.includes('address') || u.includes('tx')) return formatNumber(value);
  return formatNumber(value, 2);
}

export function OnchainPanel({ coinId, days = '30' }: { coinId: string; days?: '1' | '7' | '30' | '90' | '365' | 'max' }) {
  const currency = useSettings((s) => s.currency);
  const t = useT();
  const q = useQuery({
    queryKey: ['onchain', coinId, days],
    queryFn: ({ signal }) => api.onchain(coinId, days, { signal }),
    staleTime: 10 * 60_000,
  });

  if (q.isLoading) return <Skeleton className="h-56" />;
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return null;
  const d = q.data;

  if (!d.supported) {
    return <Card className="py-8 text-center text-sm text-slate-500">{d.reason ?? t('coin.notAvailable')}</Card>;
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {d.metrics.map((m) => (
          <Card key={m.key}>
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs uppercase tracking-wide text-slate-500">{m.label}</div>
              <span
                className={clsx(
                  'text-xs tabular',
                  m.changePct == null ? 'text-slate-500' : m.changePct >= 0 ? 'text-up' : 'text-down',
                )}
              >
                {formatPercent(m.changePct)}
              </span>
            </div>
            <div className="mt-1 text-xl font-semibold tabular">{pretty(m.latest, m.unit, currency)}</div>
            <div className="mt-2 h-12">
              {m.series.length > 2 && (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={m.series}>
                    <Area dataKey="v" type="monotone" stroke="#22d3ee" fill="rgba(34,211,238,0.14)" isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">{m.unit}</div>
          </Card>
        ))}
      </div>
      <div className="text-[11px] text-slate-500">
        {d.notes.map((n) => <div key={n}>{n}</div>)}
        <div>Source: {d.source} · {new Date(d.asOf).toLocaleString()}</div>
      </div>
    </div>
  );
}
