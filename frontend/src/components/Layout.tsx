import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Briefcase,
  Bell,
  Newspaper,
  Star,
  Search,
  Moon,
  Sun,
  GitCompare,
  Settings2,
} from 'lucide-react';
import { Suspense, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSettings } from '../lib/store';
import { useT } from '../lib/i18n';
import { api } from '../lib/api';
import { classForChange, formatCompact, formatNumber, formatPercent } from '../lib/format';
import { clsx } from 'clsx';
import { SearchModal } from './SearchModal';
import { ModeToggle } from './ModeToggle';
import { Skeleton } from './ui';
import type { Language } from '../lib/types';

const NAV = [
  { to: '/', key: 'nav.markets', icon: Activity },
  { to: '/watchlist', key: 'nav.watchlist', icon: Star },
  { to: '/portfolio', key: 'nav.portfolio', icon: Briefcase },
  { to: '/alerts', key: 'nav.alerts', icon: Bell },
  { to: '/news', key: 'nav.news', icon: Newspaper },
  { to: '/compare', key: 'nav.compare', icon: GitCompare },
] as const;

export function Layout() {
  const { theme, toggleTheme, currency, setCurrency, language, setLanguage } = useSettings();
  const t = useT();
  const [searchOpen, setSearchOpen] = useState(false);

  const globalQ = useQuery({
    queryKey: ['global', currency],
    queryFn: ({ signal }) => api.global(currency, { signal }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const g = globalQ.data;

  return (
    <div className="min-h-full">
      {/* CMC-style top global market stats bar */}
      <div className="border-b border-[var(--color-border)] bg-[var(--color-bg)] text-xs">
        <div className="flex w-full items-center justify-between gap-4 px-4 py-1.5 sm:px-6 lg:px-10 xl:px-12">
          <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap text-slate-400">
            {g ? (
              <>
                <span>
                  Cryptos:{' '}
                  <span className="font-semibold text-accent tabular">
                    {g.activeCryptocurrencies.toLocaleString()}
                  </span>
                </span>
                <span>
                  Market Cap:{' '}
                  <span className="font-semibold text-slate-200 tabular">
                    {formatCompact(g.totalMarketCap, currency)}
                  </span>{' '}
                  <span className={clsx('font-medium tabular', classForChange(g.marketCapChange24h))}>
                    {formatPercent(g.marketCapChange24h)}
                  </span>
                </span>
                <span>
                  24h Vol:{' '}
                  <span className="font-semibold text-slate-200 tabular">
                    {formatCompact(g.totalVolume, currency)}
                  </span>
                </span>
                <span className="hidden sm:inline">
                  Dominance:{' '}
                  <span className="font-semibold text-accent tabular">
                    BTC {formatNumber(g.btcDominance, 1)}%
                  </span>{' '}
                  ·{' '}
                  <span className="font-semibold text-slate-200 tabular">
                    ETH {formatNumber(g.ethDominance, 1)}%
                  </span>
                </span>
              </>
            ) : (
              <span className="text-slate-500">CryptoPulse · Real-time crypto market tracker</span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'usd' | 'idr' | 'eur')}
              aria-label={t('common.currency')}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium"
            >
              <option value="usd">USD</option>
              <option value="idr">IDR</option>
              <option value="eur">EUR</option>
            </select>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              aria-label={t('common.language')}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-xs font-medium"
            >
              <option value="id">ID</option>
              <option value="en">EN</option>
            </select>

            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('common.light') : t('common.dark')}
              title={theme === 'dark' ? t('common.light') : t('common.dark')}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-1 text-slate-400 hover:text-slate-200"
            >
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>
          </div>
        </div>
      </div>

      {/* Main CMC-style sticky navbar */}
      <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[var(--color-bg)]/95 backdrop-blur">
        <div className="flex w-full items-center gap-4 px-4 py-3 sm:px-6 lg:px-10 xl:px-12">
          <NavLink to="/" className="flex shrink-0 items-center gap-2.5 font-bold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-xs font-extrabold text-white shadow-sm">
              CP
            </span>
            <span className="text-lg">CryptoPulse</span>
          </NavLink>

          <nav className="ml-2 hidden items-center gap-1 lg:flex" aria-label="Navigasi utama">
            {NAV.map(({ to, key, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition',
                    isActive
                      ? 'bg-[var(--color-surface-2)] text-accent'
                      : 'text-slate-400 hover:bg-[var(--color-surface-2)]/60 hover:text-slate-200',
                  )
                }
              >
                <Icon size={15} />
                {t(key)}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2.5">
            <ModeToggle />

            <button
              onClick={() => setSearchOpen(true)}
              aria-label={t('common.search')}
              className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1.5 text-sm text-slate-400 transition hover:border-accent/60 hover:text-slate-200 xl:w-56 xl:justify-between"
            >
              <span className="flex items-center gap-2">
                <Search size={14} />
                <span className="hidden xl:inline">{t('common.search')}...</span>
              </span>
              <kbd className="hidden rounded bg-[var(--color-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 xl:inline">
                /
              </kbd>
            </button>

            <NavLink
              to="/settings"
              aria-label={t('nav.settings')}
              className={({ isActive }) =>
                clsx(
                  'rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 transition',
                  isActive ? 'border-accent text-accent' : 'text-slate-400 hover:text-slate-200',
                )
              }
            >
              <Settings2 size={15} />
            </NavLink>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-4 pb-2 lg:hidden" aria-label="Navigasi mobile">
          {NAV.map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                clsx(
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium',
                  isActive ? 'bg-[var(--color-surface-2)] text-accent' : 'text-slate-400',
                )
              }
            >
              <Icon size={15} />
              {t(key)}
            </NavLink>
          ))}
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              clsx(
                'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium',
                isActive ? 'bg-[var(--color-surface-2)] text-accent' : 'text-slate-400',
              )
            }
          >
            <Settings2 size={15} />
            {t('nav.settings')}
          </NavLink>
        </nav>
      </header>

      <main className="w-full px-4 py-6 sm:px-6 lg:px-10 xl:px-12">
        <Suspense
          fallback={
            <div className="space-y-4">
              <Skeleton className="h-64" />
              <Skeleton className="h-40" />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>

      <footer className="w-full border-t border-[var(--color-border)] px-4 py-6 text-center text-xs text-slate-500 sm:px-6 lg:px-10 xl:px-12">
        {t('footer.disclaimer')} · CoinGecko · Binance · CoinPaprika · CoinLore · DefiLlama ·
        blockchain.info · alternative.me · RSS
      </footer>

      {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
