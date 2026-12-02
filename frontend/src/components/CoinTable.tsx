import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';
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

type SortKey =
  | 'market_cap_rank'
  | 'current_price'
  | 'price_change_percentage_1h_in_currency'
  | 'price_change_percentage_24h'
  | 'price_change_percentage_7d_in_currency'
  | 'market_cap'
  | 'total_volume';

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
      className={clsx('px-3 py-3 font-semibold whitespace-nowrap', className)}
    >
      <button
        type="button"
        onClick={onClick}
        className={clsx(
          'inline-flex items-center gap-1 transition hover:text-slate-200',
          active && 'text-accent',
        )}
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

function ChangeCell({ value }: { value: number | null | undefined }) {
  const positive = (value ?? 0) > 0;
  const negative = (value ?? 0) < 0;
  return (
    <span className={clsx('inline-flex items-center justify-end gap-0.5 font-medium tabular', classForChange(value))}>
      {positive && <span className="text-[9px]" aria-hidden>▲</span>}
      {negative && <span className="text-[9px]" aria-hidden>▼</span>}
      {formatPercent(value)}
    </span>
  );
}

export interface TablePagination {
  page: number;
  perPage: number;
  totalItems?: number;
  hasMore: boolean;
  onPageChange: (page: number) => void;
}

export function CoinTable({
  coins,
  currency,
  title,
  live = false,
  pagination,
}: {
  coins: MarketCoin[];
  currency: Currency;
  title?: string;
  live?: boolean;
  advanced?: boolean;
  pagination?: TablePagination;
}) {
  const navigate = useNavigate();
  const fx = useFxRates();
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({
    key: 'market_cap_rank',
    dir: 'asc',
  });
  const [localPage, setLocalPage] = useState(1);
  const pageSize = pagination ? pagination.perPage : 100;

  const sorted = useMemo(() => {
    const list = [...coins];
    list.sort((a, b) => {
      const av = (a[sort.key] as number | null | undefined) ?? 0;
      const bv = (b[sort.key] as number | null | undefined) ?? 0;
      return sort.dir === 'asc' ? av - bv : bv - av;
    });
    return list;
  }, [coins, sort]);

  const totalPages = pagination
    ? Math.max(
        pagination.page + (pagination.hasMore ? 1 : 0),
        pagination.totalItems ? Math.min(100, Math.ceil(pagination.totalItems / pageSize)) : pagination.page,
      )
    : Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = pagination ? pagination.page : Math.min(localPage, totalPages);
  const startIdx = (currentPage - 1) * pageSize;
  const visible = useMemo(
    () => (pagination ? sorted : sorted.slice(startIdx, startIdx + pageSize)),
    [pagination, sorted, startIdx, pageSize],
  );

  const goToPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    if (pagination) {
      pagination.onPageChange(clamped);
    } else {
      setLocalPage(clamped);
    }
  };

  const symbols = useMemo(() => visible.slice(0, 30).map((c) => c.symbol), [visible]);
  const { ticks } = useLivePrices(live ? symbols : []);

  const toggleSort = (key: SortKey) => {
    if (!pagination) setLocalPage(1);
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));
  };

  // Live ticks from Binance are USDT (≈USD). Convert to the active currency so
  // the displayed number always matches the currency label.
  const rate = fx?.[currency] ?? 1;

  return (
    <Card className="overflow-hidden p-0">
      {title && (
        <div className="border-b border-[var(--color-border)] px-4 py-3 text-sm font-bold">{title}</div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-[var(--color-border)] bg-[var(--color-surface)] text-left text-xs text-slate-400">
            <tr>
              <th className="w-16 px-3 py-3 font-semibold">
                <button
                  type="button"
                  onClick={() => toggleSort('market_cap_rank')}
                  className={clsx(
                    'inline-flex items-center gap-1 hover:text-slate-200',
                    sort.key === 'market_cap_rank' && 'text-accent',
                  )}
                >
                  #
                  {sort.key === 'market_cap_rank' &&
                    (sort.dir === 'asc' ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}
                </button>
              </th>
              <th className="px-3 py-3 font-semibold">Name</th>
              <SortHeader
                label="Price"
                active={sort.key === 'current_price'}
                dir={sort.dir}
                onClick={() => toggleSort('current_price')}
                className="text-right"
              />
              <SortHeader
                label="1h %"
                active={sort.key === 'price_change_percentage_1h_in_currency'}
                dir={sort.dir}
                onClick={() => toggleSort('price_change_percentage_1h_in_currency')}
                className="hidden text-right md:table-cell"
              />
              <SortHeader
                label="24h %"
                active={sort.key === 'price_change_percentage_24h'}
                dir={sort.dir}
                onClick={() => toggleSort('price_change_percentage_24h')}
                className="text-right"
              />
              <SortHeader
                label="7d %"
                active={sort.key === 'price_change_percentage_7d_in_currency'}
                dir={sort.dir}
                onClick={() => toggleSort('price_change_percentage_7d_in_currency')}
                className="hidden text-right md:table-cell"
              />
              <SortHeader
                label="Market Cap"
                active={sort.key === 'market_cap'}
                dir={sort.dir}
                onClick={() => toggleSort('market_cap')}
                className="hidden text-right sm:table-cell"
              />
              <SortHeader
                label="Volume(24h)"
                active={sort.key === 'total_volume'}
                dir={sort.dir}
                onClick={() => toggleSort('total_volume')}
                className="hidden text-right lg:table-cell"
              />
              <th className="hidden px-3 py-3 text-right font-semibold whitespace-nowrap xl:table-cell">
                Circulating Supply
              </th>
              <th className="hidden px-3 py-3 text-right font-semibold whitespace-nowrap lg:table-cell">
                Last 7 Days
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]/70">
            {visible.map((c) => {
              const tick = ticks[`${c.symbol.toUpperCase()}USDT`];
              const price = tick ? tick.price * rate : c.current_price;
              const change24 = tick?.changePercent ?? c.price_change_percentage_24h;
              const change1h = c.price_change_percentage_1h_in_currency;
              const change7d = c.price_change_percentage_7d_in_currency;
              const href = `/coin/${c.id}`;
              const supplyPct =
                c.circulating_supply && c.total_supply && c.total_supply > 0
                  ? Math.min(100, (c.circulating_supply / c.total_supply) * 100)
                  : null;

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
                  className="cursor-pointer transition hover:bg-[var(--color-surface-2)]/70 focus-visible:bg-[var(--color-surface-2)] focus-visible:outline-none"
                >
                  <td className="px-3 py-3 text-slate-400">
                    <div className="flex items-center gap-2">
                      <WatchToggle id={c.id} />
                      <span className="tabular text-xs font-medium">{c.market_cap_rank}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2.5">
                      <CoinAvatar src={c.image} name={c.name} size={26} />
                      <Link
                        to={href}
                        onClick={(e) => e.stopPropagation()}
                        className="font-semibold hover:text-accent hover:underline"
                      >
                        {c.name}
                      </Link>
                      <span className="text-xs font-medium uppercase text-slate-500">{c.symbol}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-semibold tabular">
                    {tick ? <FlashPrice value={price} currency={currency} /> : formatCurrency(price, currency)}
                  </td>
                  <td className="hidden px-3 py-3 text-right md:table-cell">
                    <ChangeCell value={change1h} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <ChangeCell value={change24} />
                  </td>
                  <td className="hidden px-3 py-3 text-right md:table-cell">
                    <ChangeCell value={change7d} />
                  </td>
                  <td className="hidden px-3 py-3 text-right font-medium tabular sm:table-cell">
                    {formatCompact(c.market_cap, currency)}
                  </td>
                  <td className="hidden px-3 py-3 text-right tabular text-slate-300 lg:table-cell">
                    {formatCompact(c.total_volume, currency)}
                  </td>
                  <td className="hidden px-3 py-3 text-right xl:table-cell">
                    {c.circulating_supply ? (
                      <div className="ml-auto flex max-w-[160px] flex-col items-end gap-1">
                        <span className="text-xs font-medium tabular">
                          {formatCompact(c.circulating_supply, currency).replace(/^[^0-9]+/, '')}{' '}
                          <span className="uppercase text-slate-500">{c.symbol}</span>
                        </span>
                        {supplyPct !== null && (
                          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--color-surface-2)]">
                            <div
                              className="h-full rounded-full bg-slate-400/70"
                              style={{ width: `${supplyPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="hidden px-3 py-3 lg:table-cell">
                    <div className="flex items-center justify-end">
                      {c.sparkline_in_7d?.price ? (
                        <Sparkline
                          data={c.sparkline_in_7d.price}
                          positive={(change7d ?? 0) >= 0}
                        />
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(pagination ? totalPages > 1 || currentPage > 1 : sorted.length > pageSize) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3 text-xs text-slate-400">
          <div className="tabular">
            Showing <span className="font-semibold text-slate-200">{startIdx + 1}</span>–
            <span className="font-semibold text-slate-200">{startIdx + visible.length}</span>
            {pagination?.totalItems ? (
              <>
                {' '}
                of <span className="font-semibold text-slate-200">{pagination.totalItems.toLocaleString()}</span>
              </>
            ) : !pagination ? (
              <>
                {' '}
                of <span className="font-semibold text-slate-200">{sorted.length}</span>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              aria-label="Previous page"
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-1.5 transition hover:text-slate-200 disabled:opacity-40"
            >
              <ChevronLeft size={14} />
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
              .reduce<(number | 'ellipsis')[]>((acc, p, idx, arr) => {
                if (idx > 0 && p - arr[idx - 1] > 1) acc.push('ellipsis');
                acc.push(p);
                return acc;
              }, [])
              .map((item, idx) =>
                item === 'ellipsis' ? (
                  <span key={`e-${idx}`} className="px-1.5 text-slate-500">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => goToPage(item)}
                    className={clsx(
                      'min-w-[28px] rounded-lg px-2 py-1 font-semibold tabular transition',
                      item === currentPage
                        ? 'bg-accent text-white'
                        : 'border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)] hover:text-slate-200',
                    )}
                  >
                    {item}
                  </button>
                ),
              )}
            <button
              type="button"
              disabled={pagination ? !pagination.hasMore : currentPage >= totalPages}
              onClick={() => goToPage(currentPage + 1)}
              aria-label="Next page"
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-1.5 transition hover:text-slate-200 disabled:opacity-40"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="text-slate-500 tabular">100 coins / page</div>
        </div>
      )}
    </Card>
  );
}
