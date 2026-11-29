import { useQueries } from '@tanstack/react-query';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { Card } from './ui';
import { formatPercent } from '../lib/format';
import { useT } from '../lib/i18n';
import type { ChartPoint, ChartRange } from '../lib/types';
import { clsx } from 'clsx';

const RANGES: Array<{ range: ChartRange; label: string }> = [
  { range: '1', label: '1D' },
  { range: '7', label: '7D' },
  { range: '30', label: '30D' },
];

function trendOf(points: ChartPoint[] | undefined): {
  dir: 'up' | 'down' | 'flat';
  change: number;
  aboveSma: boolean | null;
} | null {
  if (!points || points.length < 2) return null;
  const last = points[points.length - 1].price;
  const first = points[0].price;
  const window = points.slice(-20);
  const sma = window.reduce((s, p) => s + p.price, 0) / window.length;
  const change = (last / first - 1) * 100;
  const aboveSma = window.length >= 5 ? last > sma : null;
  const dir = aboveSma === null
    ? change > 0
      ? 'up'
      : change < 0
        ? 'down'
        : 'flat'
    : aboveSma && change >= 0
      ? 'up'
      : !aboveSma && change <= 0
        ? 'down'
        : 'flat';
  return { dir, change, aboveSma };
}

export function MtfTrend({ coinId }: { coinId: string }) {
  const t = useT();
  const queries = useQueries({
    queries: RANGES.map((r) => ({
      queryKey: ['chart', coinId, 'usd', r.range],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.chart(coinId, 'usd', r.range, { signal }),
      staleTime: 2 * 60_000,
    })),
  });

  return (
    <div className="grid grid-cols-3 gap-2">
      {RANGES.map((r, i) => {
        const trend = trendOf(queries[i].data as ChartPoint[] | undefined);
        const Icon = trend?.dir === 'up' ? TrendingUp : trend?.dir === 'down' ? TrendingDown : Minus;
        return (
          <Card key={r.range} className="py-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{r.label}</span>
              <Icon
                size={15}
                className={clsx(
                  trend?.dir === 'up' && 'text-up',
                  trend?.dir === 'down' && 'text-down',
                  (!trend || trend.dir === 'flat') && 'text-slate-400',
                )}
              />
            </div>
            <div className="mt-0.5 text-sm font-semibold tabular">
              {trend ? formatPercent(trend.change) : '—'}
            </div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">
              {trend?.aboveSma == null ? '—' : trend.aboveSma ? 'above SMA20' : 'below SMA20'}
            </div>
          </Card>
        );
      })}
      <div className="col-span-3 text-[10px] text-slate-500">{t('coin.mtf')}</div>
    </div>
  );
}
