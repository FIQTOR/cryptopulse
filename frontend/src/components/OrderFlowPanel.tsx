import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Currency, OrderBookSnapshot } from '../lib/types';
import { useCvd } from '../hooks/useCvd';
import { Card } from './ui';
import { formatCompact, formatCurrency, formatNumber, timeAgo } from '../lib/format';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';

const timeTick = (t: number) =>
  new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export function OrderFlowPanel({
  symbol,
  currency,
  rate,
  book,
}: {
  symbol: string | null;
  currency: Currency;
  rate: number;
  book: OrderBookSnapshot | null;
}) {
  const t = useT();
  const { cvd, buyVolume, sellVolume, whales } = useCvd(symbol);

  const imbalance = useMemo(() => {
    if (!book) return null;
    const bid = book.bids.reduce((s, [, q]) => s + q, 0);
    const ask = book.asks.reduce((s, [, q]) => s + q, 0);
    const total = bid + ask;
    return total > 0 ? { bidPct: (bid / total) * 100, askPct: (ask / total) * 100 } : null;
  }, [book]);

  if (!symbol) {
    return <Card className="py-8 text-center text-sm text-slate-500">{t('coin.notAvailable')}</Card>;
  }

  const lastCvd = cvd.length ? cvd[cvd.length - 1].cvd : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <div className="text-xs uppercase text-slate-500">{t('coin.cvd')}</div>
          <div className={clsx('mt-1 text-lg font-semibold tabular', lastCvd >= 0 ? 'text-up' : 'text-down')}>
            {formatCompact(lastCvd * rate, currency)}
          </div>
        </Card>
        <Card>
          <div className="text-xs uppercase text-slate-500">Buy volume</div>
          <div className="mt-1 text-lg font-semibold text-up tabular">{formatCompact(buyVolume * rate, currency)}</div>
        </Card>
        <Card>
          <div className="text-xs uppercase text-slate-500">Sell volume</div>
          <div className="mt-1 text-lg font-semibold text-down tabular">{formatCompact(sellVolume * rate, currency)}</div>
        </Card>
        <Card>
          <div className="text-xs uppercase text-slate-500">{t('coin.imbalance')}</div>
          {imbalance ? (
            <>
              <div className="mt-1 flex justify-between text-sm tabular">
                <span className="text-up">{imbalance.bidPct.toFixed(1)}%</span>
                <span className="text-down">{imbalance.askPct.toFixed(1)}%</span>
              </div>
              <div className="mt-1 flex h-1.5 overflow-hidden rounded bg-down/40">
                <div className="bg-up" style={{ width: `${imbalance.bidPct}%` }} />
              </div>
            </>
          ) : (
            <div className="mt-1 text-sm text-slate-500">—</div>
          )}
        </Card>
      </div>

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold">{t('coin.cvd')}</span>
          <span className="text-[11px] text-slate-500">{t('coin.sessionNote')}</span>
        </div>
        {cvd.length > 1 ? (
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={cvd}>
              <CartesianGrid stroke="var(--color-border)" strokeDasharray="3 3" />
              <XAxis dataKey="t" tickFormatter={timeTick} fontSize={11} stroke="#64748b" />
              <YAxis fontSize={11} stroke="#64748b" tickFormatter={(v: number) => formatCompact(v * rate, currency)} width={70} />
              <Tooltip
                formatter={(v: number) => formatCompact(Number(v) * rate, currency)}
                labelFormatter={(v: number) => new Date(Number(v)).toLocaleTimeString()}
                contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8 }}
              />
              <Area type="monotone" dataKey="cvd" stroke="#22d3ee" fill="rgba(34,211,238,0.16)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="py-10 text-center text-sm text-slate-500">Menunggu transaksi…</div>
        )}
      </Card>

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-semibold">{t('coin.whales')} ≥ $100k</span>
          <span className="text-xs text-slate-500">{whales.length} terakhir</span>
        </div>
        {whales.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500">Belum ada whale trade di sesi ini.</div>
        ) : (
          <div className="space-y-1 text-sm tabular">
            {whales.map((w) => (
              <div key={w.id} className="flex items-center gap-3 border-b border-[var(--color-border)]/40 py-1">
                <span className={w.side === 'buy' ? 'text-up' : 'text-down'}>
                  {w.side === 'buy' ? 'BUY' : 'SELL'}
                </span>
                <span>{formatCurrency(w.price * rate, currency)}</span>
                <span className="text-slate-400">{formatNumber(w.qty, 4)}</span>
                <span className="ml-auto text-slate-500">{formatCompact(w.price * w.qty * rate, currency)}</span>
                <span className="w-16 text-right text-slate-500">{timeAgo(w.ts)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
