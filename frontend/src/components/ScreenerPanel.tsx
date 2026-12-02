import { useMemo, useState } from 'react';
import { Download, Filter, RotateCcw, Save } from 'lucide-react';
import type { Currency, MarketCoin } from '../lib/types';
import { CoinTable, type TablePagination } from './CoinTable';
import { Card } from './ui';
import { downloadCsv } from '../lib/export';
import { useT } from '../lib/i18n';

interface Filters {
  query: string;
  minVolume: string;
  min24: string;
  max24: string;
  min7: string;
  min30: string;
  gainersOnly: boolean;
  preset: 'all' | 'large' | 'volume' | 'gainers7d' | 'momentum' | 'losers30d';
}

const EMPTY: Filters = {
  query: '',
  minVolume: '',
  min24: '',
  max24: '',
  min7: '',
  min30: '',
  gainersOnly: false,
  preset: 'all',
};

const STORAGE = 'cryptopulse.screens';

function readSaved(): Record<string, Filters> {
  try {
    const raw = localStorage.getItem(STORAGE);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function num(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function ScreenerPanel({
  coins,
  currency,
  pagination,
}: {
  coins: MarketCoin[];
  currency: Currency;
  pagination?: TablePagination;
}) {
  const t = useT();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [saved, setSaved] = useState<Record<string, Filters>>(() => readSaved());
  const [showFilters, setShowFilters] = useState(false);

  const filtered = useMemo(() => {
    const minVolume = num(filters.minVolume);
    const min24 = num(filters.min24);
    const max24 = num(filters.max24);
    const min7 = num(filters.min7);
    const min30 = num(filters.min30);
    const q = filters.query.trim().toLowerCase();

    let list = coins.filter((c) => {
      if (q && !`${c.name} ${c.symbol}`.toLowerCase().includes(q)) return false;
      if (minVolume !== null && c.total_volume < minVolume) return false;
      const change24 = c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h ?? 0;
      const change7 = c.price_change_percentage_7d_in_currency ?? 0;
      const change30 = c.price_change_percentage_30d_in_currency ?? 0;
      if (min24 !== null && change24 < min24) return false;
      if (max24 !== null && change24 > max24) return false;
      if (min7 !== null && change7 < min7) return false;
      if (min30 !== null && change30 < min30) return false;
      if (filters.gainersOnly && change24 <= 0) return false;
      if (filters.preset === 'momentum' && !(change24 > 0 && change7 > 0)) return false;
      if (filters.preset === 'losers30d' && change30 >= 0) return false;
      return true;
    });

    const change = (c: MarketCoin, key: '24h' | '7d' | '30d') =>
      key === '24h'
        ? (c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h ?? 0)
        : key === '7d'
          ? (c.price_change_percentage_7d_in_currency ?? 0)
          : (c.price_change_percentage_30d_in_currency ?? 0);

    if (filters.preset === 'large') list = [...list].sort((a, b) => b.market_cap - a.market_cap);
    else if (filters.preset === 'volume') list = [...list].sort((a, b) => b.total_volume - a.total_volume);
    else if (filters.preset === 'gainers7d') list = [...list].sort((a, b) => change(b, '7d') - change(a, '7d'));
    else if (filters.preset === 'momentum') list = [...list].sort((a, b) => change(b, '7d') - change(a, '7d'));
    else if (filters.preset === 'losers30d') list = [...list].sort((a, b) => change(a, '30d') - change(b, '30d'));
    else list = [...list].sort((a, b) => a.market_cap_rank - b.market_cap_rank);

    return list;
  }, [coins, filters]);

  const patch = (p: Partial<Filters>) => setFilters((f) => ({ ...f, ...p }));

  const save = () => {
    const name = window.prompt('Nama tampilan:', `Screen ${Object.keys(saved).length + 1}`);
    if (!name) return;
    const next = { ...saved, [name]: filters };
    setSaved(next);
    try {
      localStorage.setItem(STORAGE, JSON.stringify(next));
    } catch {
      /* ignore quota */
    }
  };

  const exportCsv = () =>
    downloadCsv(
      'cryptopulse-markets.csv',
      filtered.map((c) => ({
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        price: c.current_price,
        change1h: c.price_change_percentage_1h_in_currency ?? '',
        change24h: c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h ?? '',
        change7d: c.price_change_percentage_7d_in_currency ?? '',
        change30d: c.price_change_percentage_30d_in_currency ?? '',
        market_cap: c.market_cap,
        volume_24h: c.total_volume,
      })),
    );

  const PRESETS: { id: Filters['preset']; label: string }[] = [
    { id: 'all', label: t('common.all') },
    { id: 'large', label: 'Large Cap' },
    { id: 'volume', label: 'Top Volume' },
    { id: 'gainers7d', label: 'Gainers 7d' },
    { id: 'momentum', label: 'Momentum' },
    { id: 'losers30d', label: 'Losers 30d' },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => patch({ preset: p.id })}
              className={
                filters.preset === p.id
                  ? 'rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white'
                  : 'rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-slate-400 transition hover:text-slate-200'
              }
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <input
            className="input w-44 py-1 text-xs"
            placeholder={`${t('common.search')}…`}
            value={filters.query}
            onChange={(e) => patch({ query: e.target.value })}
            aria-label={t('common.search')}
          />
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={
              showFilters
                ? 'flex items-center gap-1 rounded-lg border border-accent bg-accent/10 px-2.5 py-1.5 text-xs font-semibold text-accent'
                : 'flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-accent'
            }
          >
            <Filter size={12} /> {t('markets.filters')}
          </button>
          <button type="button" onClick={save} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs hover:text-accent">
            <Save size={12} /> {t('markets.saveView')}
          </button>
          <button type="button" onClick={exportCsv} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs hover:text-accent">
            <Download size={12} /> CSV
          </button>
          <button type="button" onClick={() => setFilters(EMPTY)} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs hover:text-accent">
            <RotateCcw size={12} /> {t('common.reset')}
          </button>
        </div>
      </div>

      {showFilters && (
        <Card className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{filtered.length}/{coins.length} · {t('markets.scanHint')}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <input
              className="input"
              type="number"
              min={0}
              placeholder={`${t('markets.minVolume')} (${currency.toUpperCase()})`}
              value={filters.minVolume}
              onChange={(e) => patch({ minVolume: e.target.value })}
              aria-label={t('markets.minVolume')}
            />
            <div className="flex gap-2">
              <input className="input" type="number" placeholder="24h min %" value={filters.min24} onChange={(e) => patch({ min24: e.target.value })} aria-label="24h minimum" />
              <input className="input" type="number" placeholder="24h max %" value={filters.max24} onChange={(e) => patch({ max24: e.target.value })} aria-label="24h maximum" />
            </div>
            <input className="input" type="number" placeholder="7d min %" value={filters.min7} onChange={(e) => patch({ min7: e.target.value })} aria-label="7d minimum" />
            <input className="input" type="number" placeholder="30d min %" value={filters.min30} onChange={(e) => patch({ min30: e.target.value })} aria-label="30d minimum" />
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={filters.gainersOnly} onChange={(e) => patch({ gainersOnly: e.target.checked })} />
              {t('markets.onlyGainers')}
            </label>
            <select
              className="input"
              value=""
              onChange={(e) => {
                const view = saved[e.target.value];
                if (view) setFilters(view);
              }}
              aria-label={t('markets.viewSaved')}
            >
              <option value="">{t('markets.viewSaved')}</option>
              {Object.keys(saved).map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
        </Card>
      )}

      {filtered.length === 0 ? (
        <Card className="py-8 text-center text-sm text-slate-500">
          {t('markets.noResults')}{' '}
          <button type="button" className="text-accent hover:underline" onClick={() => setFilters(EMPTY)}>
            {t('markets.clearFilters')}
          </button>
        </Card>
      ) : (
        <CoinTable
          coins={filtered}
          currency={currency}
          title={t('markets.topCoins')}
          live
          pagination={pagination}
        />
      )}
    </div>
  );
}
