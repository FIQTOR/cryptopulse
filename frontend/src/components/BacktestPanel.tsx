import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, Download } from 'lucide-react';
import { api } from '../lib/api';
import { runSmaBacktest } from '../lib/backtest';
import { Card, ErrorState, Skeleton } from './ui';
import { formatNumber, formatPercent } from '../lib/format';
import { downloadCsv } from '../lib/export';
import { useT } from '../lib/i18n';
import type { ChartRange } from '../lib/types';
import { clsx } from 'clsx';

const dateTick = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function BacktestPanel({
  coinId,
  days = '90',
}: {
  coinId: string;
  days?: ChartRange;
}) {
  const t = useT();
  const [fast, setFast] = useState(20);
  const [slow, setSlow] = useState(50);
  const [feeBps, setFeeBps] = useState(10);

  const chartQ = useQuery({
    queryKey: ['chart', coinId, 'usd', days],
    queryFn: ({ signal }) => api.chart(coinId, 'usd', days, { signal }),
    staleTime: 5 * 60_000,
  });

  const result = useMemo(
    () =>
      chartQ.data
        ? runSmaBacktest(chartQ.data, { fast, slow: Math.max(slow, fast + 1), feeBps })
        : null,
    [chartQ.data, fast, slow, feeBps],
  );

  const rows = useMemo(() => {
    if (!result) return [];
    return result.equity.map((p, i) => ({
      t: p.t,
      strategy: p.value,
      buyhold: result.buyHold[i]?.value ?? null,
    }));
  }, [result]);

  if (chartQ.isLoading) return <Skeleton className="h-72" />;
  if (chartQ.isError) return <ErrorState message={(chartQ.error as Error).message} onRetry={() => chartQ.refetch()} />;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('coin.fast')} value={fast} min={2} max={100} onChange={setFast} />
          <Field label={t('coin.slow')} value={slow} min={3} max={200} onChange={setSlow} />
          <Field label={t('coin.fee')} value={feeBps} min={0} max={500} onChange={setFeeBps} />
          <button
            type="button"
            onClick={() => chartQ.refetch()}
            className="btn-accent flex items-center gap-1"
          >
            <Play size={14} /> {t('coin.run')}
          </button>
          {result && (
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  'cryptopulse-backtest.csv',
                  result.trades.map((tr) => ({
                    entry: new Date(tr.entryT).toISOString(),
                    exit: new Date(tr.exitT).toISOString(),
                    entryPrice: tr.entryPrice,
                    exitPrice: tr.exitPrice,
                    pct: tr.pct,
                  })),
                )
              }
              className="ml-auto flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1.5 text-xs hover:text-accent"
            >
              <Download size={12} /> CSV
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Long when fast SMA &gt; slow SMA, cash otherwise. Fees charged on each position change.
          90-day window, daily data. Research only.
        </p>
      </Card>

      {result && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label={t('coin.return')} value={formatPercent(result.stats.returnPct)} accent={result.stats.returnPct} />
            <Stat label={t('coin.buyHold')} value={formatPercent(result.stats.buyHoldPct)} accent={result.stats.buyHoldPct} />
            <Stat label={t('coin.maxDD')} value={formatPercent(result.stats.maxDrawdownPct)} accent={result.stats.maxDrawdownPct} />
            <Stat label={t('coin.winRate')} value={`${formatNumber(result.stats.winRatePct, 1)}%`} />
            <Stat label={t('coin.tradesCount')} value={formatNumber(result.stats.trades)} />
          </div>

          <Card>
            <div className="mb-2 flex items-center gap-3 text-sm font-semibold">
              {t('coin.equity')}
              <span className="flex items-center gap-1 text-xs font-normal text-slate-400">
                <span className="h-2 w-2 rounded-full bg-accent" /> Strategy
              </span>
              <span className="flex items-center gap-1 text-xs font-normal text-slate-400">
                <span className="h-2 w-2 rounded-full bg-[#f59e0b]" /> {t('coin.buyHold')}
              </span>
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={rows}>
                <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="t" tickFormatter={dateTick} fontSize={11} stroke="#64748b" />
                <YAxis fontSize={11} stroke="#64748b" domain={['auto', 'auto']} width={48} />
                <Tooltip
                  labelFormatter={(v: number) => new Date(Number(v)).toLocaleDateString()}
                  formatter={(v: number) => formatNumber(Number(v), 2)}
                  contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }}
                />
                <Line type="monotone" dataKey="strategy" stroke="#22d3ee" dot={false} strokeWidth={2} />
                <Line type="monotone" dataKey="buyhold" stroke="#f59e0b" dot={false} strokeWidth={1.5} strokeDasharray="4 4" />
              </LineChart>
            </ResponsiveContainer>
          </Card>

          {result.trades.length > 0 && (
            <Card className="overflow-x-auto p-0">
              <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm font-semibold">
                {t('coin.tradesCount')} ({result.trades.length})
              </div>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500">
                  <tr className="border-b border-[var(--color-border)]">
                    <th className="px-3 py-2 font-normal">Entry</th>
                    <th className="px-3 py-2 font-normal">Exit</th>
                    <th className="px-3 py-2 text-right font-normal">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {result.trades.slice(-10).reverse().map((tr, i) => (
                    <tr key={`${tr.entryT}-${i}`} className="border-b border-[var(--color-border)]/50">
                      <td className="px-3 py-1.5 text-slate-400">{new Date(tr.entryT).toLocaleDateString()}</td>
                      <td className="px-3 py-1.5 text-slate-400">{new Date(tr.exitT).toLocaleDateString()}</td>
                      <td className={clsx('px-3 py-1.5 text-right tabular', tr.pct >= 0 ? 'text-up' : 'text-down')}>
                        {formatPercent(tr.pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="text-xs text-slate-400">
      <span className="mb-1 block">{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
        className="input w-24"
      />
    </label>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: number }) {
  return (
    <Card>
      <div className="text-xs uppercase text-slate-500">{label}</div>
      <div className={clsx('mt-1 text-lg font-semibold tabular', accent != null && (accent >= 0 ? 'text-up' : 'text-down'))}>
        {value}
      </div>
    </Card>
  );
}
