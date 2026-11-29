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
import { useSettings } from '../lib/store';
import { useT } from '../lib/i18n';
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

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-20 border-b border-[var(--color-border)] bg-[var(--color-bg)]/90 backdrop-blur">
        <div className="flex w-full items-center gap-3 px-4 py-3">
          <NavLink to="/" className="flex shrink-0 items-center gap-2 font-bold">
            <span className="text-accent text-xl">🪙</span>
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
                    'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition',
                    isActive
                      ? 'bg-[var(--color-surface-2)] text-accent'
                      : 'text-slate-400 hover:text-slate-200',
                  )
                }
              >
                <Icon size={15} />
                {t(key)}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <ModeToggle />

            <button
              onClick={() => setSearchOpen(true)}
              aria-label={t('common.search')}
              className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm text-slate-400 hover:text-slate-200"
            >
              <Search size={15} />
              <span className="hidden xl:inline">{t('common.search')}</span>
            </button>

            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'usd' | 'idr' | 'eur')}
              aria-label={t('common.currency')}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-sm"
            >
              <option value="usd">USD</option>
              <option value="idr">IDR</option>
              <option value="eur">EUR</option>
            </select>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              aria-label={t('common.language')}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-sm"
            >
              <option value="id">ID</option>
              <option value="en">EN</option>
            </select>

            <NavLink
              to="/settings"
              aria-label={t('nav.settings')}
              className={({ isActive }) =>
                clsx(
                  'rounded-lg border border-[var(--color-border)] p-2',
                  isActive ? 'text-accent' : 'text-slate-400 hover:text-slate-200',
                )
              }
            >
              <Settings2 size={15} />
            </NavLink>

            <button
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('common.light') : t('common.dark')}
              title={theme === 'dark' ? t('common.light') : t('common.dark')}
              className="rounded-lg border border-[var(--color-border)] p-2 text-slate-400 hover:text-slate-200"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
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
                  'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm',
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
                'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm',
                isActive ? 'bg-[var(--color-surface-2)] text-accent' : 'text-slate-400',
              )
            }
          >
            <Settings2 size={15} />
            {t('nav.settings')}
          </NavLink>
        </nav>
      </header>

      <main className="w-full px-4 py-6">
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

      <footer className="w-full px-4 py-8 text-center text-xs text-slate-500">
        {t('footer.disclaimer')} · CoinGecko · Binance · CoinPaprika · CoinLore · DefiLlama ·
        blockchain.info · alternative.me · RSS
      </footer>

      {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
    </div>
  );
}
