import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import type { Currency, TradeTick } from '../lib/types';
import { formatCurrency, formatNumber } from '../lib/format';
import { clsx } from 'clsx';

/**
 * Realtime trade tape (a.k.a. "market trades" / time & sales).
 * Newest trade on top, colored by aggressor side.
 *
 * Binance prices are USDT (≈USD); `rate` converts them to the selected currency.
 */
export function RecentTrades({
  trades,
  currency = 'usd',
  rate = 1,
  paused,
  onTogglePause,
}: {
  trades: TradeTick[];
  currency?: Currency;
  rate?: number;
  paused?: boolean;
  onTogglePause?: () => void;
}) {
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const [whalesOnly, setWhalesOnly] = useState(false);
  const whaleMin = 100_000;
  const whaleCount = trades.filter((t) => t.price * t.qty >= whaleMin).length;
  const view = whalesOnly ? trades.filter((t) => t.price * t.qty >= whaleMin) : trades;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs uppercase text-slate-500">Recent Trades</span>
        <button
          type="button"
          onClick={() => setWhalesOnly((v) => !v)}
          aria-pressed={whalesOnly}
          className={clsx(
            'ml-2 rounded-md border px-1.5 py-0.5 text-[10px]',
            whalesOnly ? 'border-accent text-accent' : 'border-[var(--color-border)] text-slate-500',
          )}
        >
          🐋 ≥$100k ({whaleCount})
        </button>
        {onTogglePause && (
          <button
            type="button"
            onClick={onTogglePause}
            aria-pressed={Boolean(paused)}
            className="flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-0.5 text-xs text-slate-400 hover:text-slate-200"
          >
            {paused ? <Play size={11} /> : <Pause size={11} />}
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
      </div>
      <div className="grid grid-cols-3 px-2 pb-1 text-xs uppercase text-slate-500">
        <span>Harga</span>
        <span className="text-right">Jumlah</span>
        <span className="text-right">Nilai</span>
      </div>
      <div className="max-h-[420px] overflow-y-auto tabular">
        {view.length === 0 && (
          <div className="py-8 text-center text-sm text-slate-500">
            {whalesOnly ? 'Belum ada whale trade.' : 'Menunggu transaksi…'}
          </div>
        )}
        {view.map((t) => (
          <div
            key={t.id}
            className={clsx(
              'grid grid-cols-3 px-2 py-[3px] text-sm',
              t.price * t.qty >= whaleMin && 'bg-accent/5',
            )}
          >
            <span className={clsx(t.side === 'buy' ? 'text-up' : 'text-down')}>
              {formatCurrency(t.price * safeRate, currency)}
            </span>
            <span className="text-right text-slate-300">{formatNumber(t.qty, 5)}</span>
            <span className="text-right text-slate-400">
              {formatCurrency(t.price * t.qty * safeRate, currency)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
