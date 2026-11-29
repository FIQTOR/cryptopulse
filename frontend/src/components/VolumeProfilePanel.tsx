import { useMemo } from 'react';
import type { ChartPoint, Currency } from '../lib/types';
import { pointOfControl, volumeProfile } from '../lib/volumeProfile';
import { Card } from './ui';
import { formatCurrency } from '../lib/format';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';

export function VolumeProfilePanel({
  points,
  currency,
  rate = 1,
}: {
  points: ChartPoint[];
  currency: Currency;
  rate?: number;
}) {
  const t = useT();
  const profile = useMemo(() => volumeProfile(points, 24), [points]);
  const poc = useMemo(() => pointOfControl(profile), [profile]);

  if (profile.length === 0) return null;
  const max = Math.max(...profile.map((b) => b.volume)) || 1;

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-semibold">{t('coin.volumeProfile')}</span>
        {poc && (
          <span className="text-xs text-slate-500">
            POC {formatCurrency(poc.price * rate, currency)}
          </span>
        )}
      </div>
      <div className="space-y-[2px]">
        {[...profile].reverse().map((bin, i) => {
          const isPoc = poc !== null && Math.abs(bin.price - poc.price) < 1e-9;
          return (
            <div key={`${bin.price}-${i}`} className="flex items-center gap-2 text-[11px] tabular">
              <span className="w-24 shrink-0 text-right text-slate-500">
                {formatCurrency(bin.price * rate, currency)}
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded bg-[var(--color-surface-2)]">
                <div
                  className={clsx('h-full', isPoc ? 'bg-accent' : 'bg-accent/35')}
                  style={{ width: `${Math.max(2, (bin.volume / max) * 100)}%` }}
                />
              </div>
              <span className="w-16 shrink-0 text-right text-slate-400">
                {Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(bin.volume)}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
