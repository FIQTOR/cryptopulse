import { useQuery } from '@tanstack/react-query';
import { Activity, Gauge, TrendingDown, TrendingUp } from 'lucide-react';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import type { Currency } from '../lib/types';
import { ErrorState, Skeleton } from './ui';
import { formatCompact, formatNumber, formatPercent } from '../lib/format';

function riskLabel(volatilityPct: number): { label: string; tone: string } {
  if (volatilityPct < 40) return { label: 'Rendah', tone: 'text-up' };
  if (volatilityPct < 80) return { label: 'Sedang', tone: 'text-yellow-400' };
  return { label: 'Tinggi', tone: 'text-down' };
}

function Metric({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)]/40 p-3"
      title={hint}
    >
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-slate-500">
        {icon}
        {label}
      </div>
      <div className={clsx('mt-1 text-lg font-semibold tabular', tone)}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] leading-snug text-slate-500">{hint}</div>}
    </div>
  );
}

/**
 * Historical risk/return metrics computed server-side from the price series.
 * `compact` is used in Simple mode: only the three metrics a beginner needs.
 */
export function AnalyticsPanel({
  coinId,
  currency,
  compact = false,
}: {
  coinId: string;
  currency: Currency;
  compact?: boolean;
}) {
  const q30 = useQuery({
    queryKey: ['analytics', coinId, currency, '30'],
    queryFn: ({ signal }) => api.analytics(coinId, currency, '30', { signal }),
  });
  const q90 = useQuery({
    queryKey: ['analytics', coinId, currency, '90'],
    queryFn: ({ signal }) => api.analytics(coinId, currency, '90', { signal }),
    enabled: !compact,
  });

  if (q30.isLoading) return <Skeleton className="h-40" />;
  if (q30.isError || !q30.data) {
    return (
      <ErrorState
        message={(q30.error as Error | null)?.message ?? 'Metrik analytics belum tersedia'}
        onRetry={() => q30.refetch()}
      />
    );
  }

  const a = q30.data;
  const risk = riskLabel(a.volatilityPct);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold">Analitik 30 hari</span>
        <span className="text-xs text-slate-500">
          {a.points} titik data · sampel {formatNumber(a.samplingHours, 1)} jam
        </span>
      </div>

      <div className={clsx('grid gap-2', compact ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-3')}>
        <Metric
          label="Return 30d"
          value={formatPercent(a.changePct)}
          tone={a.changePct >= 0 ? 'text-up' : 'text-down'}
          icon={<TrendingUp size={12} />}
        />
        <Metric
          label="Volatilitas (annual)"
          value={`${formatNumber(a.volatilityPct, 1)}%`}
          tone={risk.tone}
          hint={`Risiko ${risk.label.toLowerCase()} — seberapa liar harga bergerak.`}
          icon={<Activity size={12} />}
        />
        <Metric
          label="Max drawdown"
          value={formatPercent(a.maxDrawdownPct)}
          tone="text-down"
          hint="Penurunan terbesar dari puncak ke titik terendah pada periode ini."
          icon={<TrendingDown size={12} />}
        />

        {!compact && (
          <>
            <Metric
              label="Sharpe (annual)"
              value={formatNumber(a.sharpe, 2)}
              hint="Return per unit risiko. >1 dianggap baik untuk aset volatil."
              icon={<Gauge size={12} />}
            />
            <Metric
              label="Jarak dari puncak"
              value={formatPercent(a.fromHighPct)}
              tone={a.fromHighPct < 0 ? 'text-down' : 'text-up'}
              hint="Seberapa jauh harga sekarang dari titik tertinggi di periode ini."
            />
            <Metric
              label="Tren volume"
              value={formatPercent(a.volumeChangePct)}
              tone={a.volumeChangePct >= 0 ? 'text-up' : 'text-down'}
              hint={`Rata-rata volume ${formatCompact(a.avgVolume, currency)}.`}
            />
          </>
        )}
      </div>

      {!compact && (
        <div className="grid gap-2 text-xs text-slate-400 sm:grid-cols-3">
          <div className="rounded-lg bg-[var(--color-surface-2)]/40 p-2">
            Hari terbaik: <span className="font-medium text-up">{formatPercent(a.bestDayPct)}</span>
          </div>
          <div className="rounded-lg bg-[var(--color-surface-2)]/40 p-2">
            Hari terburuk: <span className="font-medium text-down">{formatPercent(a.worstDayPct)}</span>
          </div>
          <div className="rounded-lg bg-[var(--color-surface-2)]/40 p-2">
            Range: {formatCompact(a.low, currency)} – {formatCompact(a.high, currency)}
          </div>
        </div>
      )}

      {!compact && q90.data && (
        <div className="grid gap-2 border-t border-[var(--color-border)] pt-3 text-xs text-slate-400 sm:grid-cols-4">
          <div>
            90d return:{' '}
            <span className={q90.data.changePct >= 0 ? 'text-up' : 'text-down'}>
              {formatPercent(q90.data.changePct)}
            </span>
          </div>
          <div>90d volatilitas: {formatNumber(q90.data.volatilityPct, 1)}%</div>
          <div>90d drawdown: {formatPercent(q90.data.maxDrawdownPct)}</div>
          <div>90d Sharpe: {formatNumber(q90.data.sharpe, 2)}</div>
        </div>
      )}

      <p className="text-[11px] leading-snug text-slate-500">
        Dihitung dari data historis (bukan prediksi). Volatilitas & Sharpe disetahunkan dari
        jarak sampel; drawdown memakai harga penutupan.
      </p>
    </div>
  );
}
