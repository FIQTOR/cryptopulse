import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Currency, MarketCoin } from '../lib/types';
import { classForChange, formatCompact, formatCurrency, formatPercent } from '../lib/format';
import { Sparkline } from './Sparkline';
import { WatchToggle } from './WatchToggle';
import { CoinAvatar } from './CoinAvatar';
import { useLivePrices } from '../hooks/useLivePrices';
import { usePriceFlash } from '../hooks/usePriceFlash';
import { useFxRates } from '../hooks/useFxRates';
import { Card } from './ui';
import { clsx } from 'clsx';

type SortKey = 'market_cap_rank' | 'current_price' | 'price_change_percentage_24h';

function SortHeader({
  label,
  active,
  dir,
  onClick,
  className,
}: {
  label: string;
  active: boolean;
  dir: 'asc' | 'desc';
  onClick: () => void;
  className?: string;
}) {
  return (
    <th
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={clsx('px-3 py-2 font-normal', className)}
    >
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 hover:text-slate-200"
      >
        {label}
        {active &&
          (dir === 'asc' ? (
            <ArrowUp size={12} aria-hidden />
          ) : (
            <ArrowDown size={12} aria-hidden />
          ))}
      </button>
    </th>
  );
}

/** Price with a green/red blink on each live tick move. */
function FlashPrice({ value, currency }: { value: number; currency: Currency }) {
  const flash = usePriceFlash(value);
  return (
    <span
      key={flash.key}
      className={clsx(
        flash.dir === 'up' && 'flash-up',
        flash.dir === 'down' && 'flash-down',
      )}
    >
      {formatCurrency(value, currency)}
    </span>
  );
}

export function CoinTable({
  coins,
  currency,
  title,
  live = false,
  advanced = true,
}: {
  coins: MarketCoin[];
  currency: Currency;
  title?: string;
  live?: boolean;
  advanced?: boolean;
}) {
  const navigate = useNavigate();
  const fx = useFxRates();
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'market_cap_rank',
    dir: 'asc',
  });

  const symbols = useMemo(() => coins.slice(0, 30).map((c) => c.symbol), [coins]);
  const { ticks } = useLivePrices(live ? symbols : []);

  const sorted = useMemo(() => {
    const list = [...coins];
    list.sort((a, b) => {
      const av = a[sort.key] ?? 0;
      const bv = b[sort.key] ?? 0;
      return sort.dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [coins, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));

  // Live ticks from Binance are USDT (≈USD). Convert to the active currency so
  // the displayed number always matches the currency label.
  const rate = fx?.[currency] ?? 1;

  return (
    <Card className="overflow-hidden p-0">
      {title && (
        <div className="border-b border-[var(--color-border)] px-4 py-3 font-semibold">{title}</div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500">
            <tr className="border-b border-[var(--color-border)]">
              <th className="px-3 py-2 font-normal">#</th>
              <th className="px-3 py-2 font-normal">Coin</th>
              <SortHeader
                label="Price"
                active={sort.key === 'current_price'}
                dir={sort.dir}
                onClick={() => toggleSort('current_price')}
                className="text-right"
              />
              <SortHeader
                label="24h"
                active={sort.key === 'price_change_percentage_24h'}
                dir={sort.dir}
                onClick={() => toggleSort('price_change_percentage_24h')}
                className="text-right"
              />
              {advanced && (
                <th className="hidden px-3 py-2 text-right font-normal sm:table-cell">Market Cap</th>
              )}
              {advanced && (
                <th className="hidden px-3 py-2 text-right font-normal md:table-cell">7d</th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => {
              const tick = ticks[`${c.symbol.toUpperCase()}USDT`];
              const price = tick ? tick.price * rate : c.current_price;
              const change24 = tick?.changePercent ?? c.price_change_percentage_24h;
              const href = `/coin/${c.id}`;
              return (
                <tr
                  key={c.id}
                  tabIndex={0}
                  onClick={() => navigate(href)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(href);
                    }
                  }}
                  className="cursor-pointer border-b border-[var(--color-border)]/50 transition hover:bg-[var(--color-surface-2)] focus-visible:bg-[var(--color-surface-2)] focus-visible:outline-none"
                >
                  <td className="px-3 py-2 text-slate-500">{c.market_cap_rank}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <WatchToggle id={c.id} />
                      <CoinAvatar src={c.image} name={c.name} size={24} />
                      <Link
                        to={href}
                        onClick={(e) => e.stopPropagation()}
                        className="font-medium hover:text-accent hover:underline"
                      >
                        {c.name}
                      </Link>
                      <span className="text-xs uppercase text-slate-500">{c.symbol}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular">
                    {tick ? <FlashPrice value={price} currency={currency} /> : formatCurrency(price, currency)}
                  </td>
                  <td className={clsx('px-3 py-2 text-right tabular', classForChange(change24))}>
                    {formatPercent(change24)}
                  </td>
                  {advanced && (
                    <td className="hidden px-3 py-2 text-right tabular sm:table-cell">
                      {formatCompact(c.market_cap, currency)}
                    </td>
                  )}
                  {advanced && (
                    <td className="hidden px-3 py-2 md:table-cell">
                      <div className="flex items-center justify-end gap-3">
                        <span className={classForChange(c.price_change_percentage_7d_in_currency)}>
                          {formatPercent(c.price_change_percentage_7d_in_currency)}
                        </span>
                        {c.sparkline_in_7d?.price && (
                          <Sparkline
                            data={c.sparkline_in_7d.price}
                            positive={(c.price_change_percentage_7d_in_currency ?? 0) >= 0}
                          />
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
