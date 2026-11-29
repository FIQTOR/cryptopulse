import { useMemo, useRef, useState } from 'react';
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
import { Download, Plus, X } from 'lucide-react';
import { api } from '../lib/api';
import { Card, ErrorState, Skeleton } from '../components/ui';
import { formatNumber, formatPercent } from '../lib/format';
import { downloadCsv, exportContainerPng } from '../lib/export';
import { useT } from '../lib/i18n';
import type { ChartRange } from '../lib/types';
import { clsx } from 'clsx';

const COLORS = ['#22d3ee', '#a78bfa', '#f472b6', '#facc15', '#4ade80', '#fb923c'];
const RANGES: ChartRange[] = ['7', '30', '90', '365'];

const dateTick = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function ComparePage() {
  const t = useT();
  const [ids, setIds] = useState<string[]>(['bitcoin', 'ethereum']);
  const [pick, setPick] = useState('');
  const [days, setDays] = useState<ChartRange>('30');
  const chartRef = useRef<HTMLDivElement>(null);

  const marketsQ = useQuery({
    queryKey: ['markets', 'usd', 250],
    queryFn: ({ signal }) => api.markets('usd', 250, 1, { signal }),
    staleTime: 60_000,
  });

  const compareQ = useQuery({
    queryKey: ['compare', ids.join(','), days],
    queryFn: ({ signal }) => api.compare(ids, days, { signal }),
    enabled: ids.length >= 1,
    staleTime: 5 * 60_000,
  });

  const rows = useMemo(() => {
    const data = compareQ.data;
    if (!data) return [];
    const byT = new Map<number, Record<string, number | null>>();
    for (const series of data.series) {
      for (const p of series.points) {
        const row = byT.get(p.t) ?? { t: p.t };
        row[series.id] = p.value;
        byT.set(p.t, row);
      }
    }
    return [...byT.values()].sort((a, b) => Number(a.t) - Number(b.t));
  }, [compareQ.data]);

  const add = () => {
    const id = pick.trim().toLowerCase();
    if (!id || ids.includes(id) || ids.length >= 6) return;
    setIds((prev) => [...prev, id]);
    setPick('');
  };

  const exportRows = () =>
    downloadCsv(
      'cryptopulse-compare.csv',
      rows.map((r) => {
        const out: Record<string, unknown> = { time: new Date(Number(r.t)).toISOString() };
        for (const id of ids) out[id] = r[id];
        return out;
      }),
    );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{t('compare.title')}</h1>
        <p className="text-xs text-slate-500">{t('compare.subtitle')}</p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          {ids.map((id, i) => {
            const meta = marketsQ.data?.find((c) => c.id === id);
            return (
              <span
                key={id}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-2 py-1 text-sm"
              >
                <span className="h-2 w-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                {meta?.symbol.toUpperCase() ?? id.toUpperCase()}
                <button
                  type="button"
                  aria-label={`Remove ${id}`}
                  onClick={() => setIds((prev) => prev.filter((x) => x !== id))}
                  className="text-slate-500 hover:text-down"
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
          <input
            list="compare-coins"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder={t('compare.addCoin')}
            className="input w-48"
            aria-label={t('compare.addCoin')}
          />
          <datalist id="compare-coins">
            {(marketsQ.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.symbol})
              </option>
            ))}
          </datalist>
          <button type="button" onClick={add} disabled={ids.length >= 6} className="btn-accent flex items-center gap-1 disabled:opacity-40">
            <Plus size={14} /> {t('common.add')}
          </button>

          <div className="ml-auto flex gap-1 rounded-lg border border-[var(--color-border)] p-0.5">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setDays(r)}
                className={clsx(
                  'rounded-md px-2.5 py-1 text-xs',
                  days === r ? 'bg-accent text-black' : 'text-slate-400 hover:text-slate-200',
                )}
              >
                {r === '365' ? '1Y' : `${r}D`}
              </button>
            ))}
          </div>
          <button type="button" onClick={exportRows} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs hover:text-accent">
            <Download size={12} /> CSV
          </button>
          <button
            type="button"
            onClick={() => exportContainerPng(chartRef.current, 'cryptopulse-compare.png')}
            className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs hover:text-accent"
          >
            <Download size={12} /> PNG
          </button>
        </div>
        {ids.length < 2 && (
          <p className="mt-2 text-xs text-slate-500">{t('compare.needTwo')}</p>
        )}
      </Card>

      {compareQ.isLoading && <Skeleton className="h-80" />}
      {compareQ.isError && (
        <ErrorState message={(compareQ.error as Error).message} onRetry={() => compareQ.refetch()} />
      )}

      {compareQ.data && (
        <>
          <Card>
            <div className="mb-2 text-sm font-semibold">{t('compare.normalized')}</div>
            <div ref={chartRef}>
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={rows}>
                  <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
                  <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={dateTick} fontSize={11} stroke="#64748b" />
                  <YAxis fontSize={11} stroke="#64748b" domain={['auto', 'auto']} width={48} />
                  <Tooltip
                    labelFormatter={(v: number) => new Date(Number(v)).toLocaleDateString()}
                    formatter={(v: number, name: string) => [
                      formatNumber(Number(v), 2),
                      compareQ.data?.series.find((s) => s.id === name)?.symbol ?? name,
                    ]}
                    contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }}
                  />
                  {compareQ.data.series.map((s, i) => (
                    <Line
                      key={s.id}
                      type="monotone"
                      dataKey={s.id}
                      name={s.id}
                      stroke={COLORS[i % COLORS.length]}
                      dot={false}
                      strokeWidth={2}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr className="border-b border-[var(--color-border)]">
                  <th className="px-3 py-2 font-normal">Coin</th>
                  <th className="px-3 py-2 text-right font-normal">{t('compare.return')}</th>
                  <th className="px-3 py-2 text-right font-normal">{t('compare.volatility')}</th>
                  <th className="px-3 py-2 text-right font-normal">{t('compare.drawdown')}</th>
                  <th className="px-3 py-2 text-right font-normal">{t('compare.beta')}</th>
                  <th className="px-3 py-2 text-right font-normal">Corr. BTC</th>
                </tr>
              </thead>
              <tbody>
                {compareQ.data.metrics.map((m) => (
                  <tr key={m.id} className="border-b border-[var(--color-border)]/50">
                    <td className="px-3 py-2 font-medium">{m.symbol} <span className="text-slate-500">{m.name}</span></td>
                    <td className={clsx('px-3 py-2 text-right tabular', m.returnPct >= 0 ? 'text-up' : 'text-down')}>{formatPercent(m.returnPct)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatNumber(m.volatilityPct, 1)}%</td>
                    <td className="px-3 py-2 text-right text-down tabular">{formatPercent(m.maxDrawdownPct)}</td>
                    <td className="px-3 py-2 text-right tabular">{m.betaVsBtc == null ? '—' : formatNumber(m.betaVsBtc, 2)}</td>
                    <td className="px-3 py-2 text-right tabular">{m.correlationVsBtc == null ? '—' : formatNumber(m.correlationVsBtc, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card>
            <div className="mb-2 text-sm font-semibold">{t('compare.correlation')}</div>
            <p className="mb-2 text-xs text-slate-500">{t('compare.matrix')}</p>
            <div className="overflow-x-auto">
              <table className="text-xs">
                <thead>
                  <tr>
                    <th />
                    {compareQ.data.correlation.ids.map((id) => (
                      <th key={id} className="px-2 py-1 text-slate-500">{id.slice(0, 6).toUpperCase()}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {compareQ.data.correlation.matrix.map((row, i) => (
                    <tr key={compareQ.data!.correlation.ids[i]}>
                      <th className="px-2 py-1 text-left text-slate-500">
                        {compareQ.data!.correlation.ids[i].slice(0, 6).toUpperCase()}
                      </th>
                      {row.map((v, j) => (
                        <td
                          key={j}
                          className="px-2 py-1 text-center tabular"
                          style={{
                            background:
                              i === j
                                ? 'rgba(34,211,238,0.25)'
                                : v >= 0
                                  ? `rgba(34,197,94,${Math.min(Math.abs(v), 1) * 0.28})`
                                  : `rgba(239,68,68,${Math.min(Math.abs(v), 1) * 0.28})`,
                          }}
                        >
                          {v.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
