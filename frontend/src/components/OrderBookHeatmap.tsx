import { useMemo } from 'react';
import type { Currency, OrderBookSnapshot } from '../lib/types';
import { formatCurrency, formatNumber } from '../lib/format';
import { clsx } from 'clsx';

/**
 * Visual order book "heatmap":
 *  - asks stacked above the spread (red), bids below (green)
 *  - each row's background intensity scales with relative size (cumulative depth)
 *  - the spread row shows mid price + spread %
 *
 * Binance prices are USDT (≈USD); `rate` converts them to the selected currency.
 */
export function OrderBookHeatmap({
  book,
  currency = 'usd',
  rate = 1,
  levels = 12,
}: {
  book: OrderBookSnapshot | null;
  currency?: Currency;
  rate?: number;
  levels?: number;
}) {
  const view = useMemo(() => {
    if (!book) return null;

    const asks = book.asks.slice(0, levels); // ascending price
    const bids = book.bids.slice(0, levels); // descending price
    if (!asks.length || !bids.length) return null;

    // Cumulative depth from best price outward.
    const askCum: { price: number; qty: number; cum: number }[] = [];
    let acc = 0;
    for (const [price, qty] of asks) {
      acc += qty;
      askCum.push({ price, qty, cum: acc });
    }
    const bidCum: { price: number; qty: number; cum: number }[] = [];
    acc = 0;
    for (const [price, qty] of bids) {
      acc += qty;
      bidCum.push({ price, qty, cum: acc });
    }

    const maxCum = Math.max(askCum.at(-1)!.cum, bidCum.at(-1)!.cum) || 1;
    const bestAsk = asks[0][0];
    const bestBid = bids[0][0];
    const mid = (bestAsk + bestBid) / 2;
    const spread = bestAsk - bestBid;
    const spreadPct = (spread / mid) * 100;

    const bidTotal = bids.reduce((s, [, q]) => s + q, 0);
    const askTotal = asks.reduce((s, [, q]) => s + q, 0);
    const depthTotal = bidTotal + askTotal;
    const bidPct = depthTotal > 0 ? (bidTotal / depthTotal) * 100 : 50;

    return { askCum, bidCum, maxCum, mid, spread, spreadPct, bidPct };
  }, [book, levels]);

  if (!view) {
    return <div className="py-10 text-center text-sm text-slate-500">Menghubungkan order book…</div>;
  }

  // Asks are displayed highest-price first (top), best ask nearest the middle.
  const asksTopDown = [...view.askCum].reverse();
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;

  return (
    <div className="text-sm tabular">
      <div className="grid grid-cols-3 px-2 pb-1 text-xs uppercase text-slate-500">
        <span>Harga</span>
        <span className="text-right">Size</span>
        <span className="text-right">Kumulatif</span>
      </div>

      {asksTopDown.map((l, i) => (
        <Row
          key={`a${i}`}
          price={l.price}
          qty={l.qty}
          cum={l.cum}
          maxCum={view.maxCum}
          side="ask"
          currency={currency}
          rate={safeRate}
        />
      ))}

      <div className="my-1 flex items-center justify-between gap-2 rounded-lg bg-[var(--color-surface-2)] px-2 py-1">
        <span className="text-[10px] uppercase text-slate-500">Bid {view.bidPct.toFixed(0)}%</span>
        <div className="flex h-1 flex-1 overflow-hidden rounded bg-down/40">
          <div className="bg-up" style={{ width: `${view.bidPct}%` }} />
        </div>
        <span className="text-[10px] uppercase text-slate-500">Ask {(100 - view.bidPct).toFixed(0)}%</span>
      </div>

      <div className="my-1 flex items-center justify-between rounded-lg bg-[var(--color-surface-2)] px-2 py-1.5">
        <span className="text-base font-semibold text-accent">
          {formatCurrency(view.mid * safeRate, currency)}
        </span>
        <span className="text-xs text-slate-400">
          Spread {formatCurrency(view.spread * safeRate, currency)} ({view.spreadPct.toFixed(3)}%)
        </span>
      </div>

      {view.bidCum.map((l, i) => (
        <Row
          key={`b${i}`}
          price={l.price}
          qty={l.qty}
          cum={l.cum}
          maxCum={view.maxCum}
          side="bid"
          currency={currency}
          rate={safeRate}
        />
      ))}
    </div>
  );
}

function Row({
  price,
  qty,
  cum,
  maxCum,
  side,
  currency,
  rate,
}: {
  price: number;
  qty: number;
  cum: number;
  maxCum: number;
  side: 'bid' | 'ask';
  currency: Currency;
  rate: number;
}) {
  const intensity = Math.min(cum / maxCum, 1);
  const pct = Math.max(intensity * 100, 2);
  const color = side === 'bid' ? '34,197,94' : '239,68,68';
  return (
    <div className="relative grid grid-cols-3 px-2 py-[3px]">
      {/* depth heat bar */}
      <div
        className="absolute inset-y-0 right-0"
        style={{ width: `${pct}%`, backgroundColor: `rgba(${color},${0.1 + intensity * 0.35})` }}
      />
      <span className={clsx('relative z-10', side === 'bid' ? 'text-up' : 'text-down')}>
        {formatCurrency(price * rate, currency)}
      </span>
      <span className="relative z-10 text-right text-slate-300">{formatNumber(qty, 4)}</span>
      <span className="relative z-10 text-right text-slate-400">{formatNumber(cum, 4)}</span>
    </div>
  );
}
