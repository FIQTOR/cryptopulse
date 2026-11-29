import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  Currency,
  Holding,
  Language,
  Mode,
  PriceAlert,
  Transaction,
} from './types';
import {
  DEFAULT_INDICATOR_PARAMS,
  normalizeIndicatorParams,
  type IndicatorParams,
} from './indicatorsConfig';

function uid(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface WatchlistState {
  ids: string[];
  toggle: (id: string) => void;
  has: (id: string) => boolean;
}

export const useWatchlist = create<WatchlistState>()(
  persist(
    (set, get) => ({
      ids: ['bitcoin', 'ethereum'],
      toggle: (id) =>
        set((s) => ({
          ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id],
        })),
      has: (id) => get().ids.includes(id),
    }),
    { name: 'cryptopulse.watchlist' },
  ),
);

export interface PortfolioState {
  holdings: Holding[];
  transactions: Transaction[];
  realizedPnlUsd: number;
  add: (h: Holding) => void;
  sell: (coinId: string, amount: number, priceUsd: number, feeUsd?: number) => void;
  update: (coinId: string, patch: Partial<Holding>) => void;
  remove: (coinId: string) => void;
  clear: () => void;
  importTransactions: (transactions: Transaction[]) => void;
}

/**
 * Replay a transaction log into holdings + realized P&L. Buys use a weighted
 * average cost; sells realize (price − average cost) × quantity − fee. Oversells
 * are clamped to the available quantity so a bad CSV cannot create negative
 * positions.
 */
export function replayTransactions(transactions: Transaction[]): {
  holdings: Holding[];
  realizedPnlUsd: number;
} {
  const positions = new Map<
    string,
    { coinId: string; symbol: string; name: string; amount: number; buyPrice: number }
  >();
  let realized = 0;

  const sorted = [...transactions].sort((a, b) => a.at - b.at);
  for (const tx of sorted) {
    if (!(tx.amount > 0) || !(tx.priceUsd > 0)) continue;
    const existing = positions.get(tx.coinId);
    if (tx.type === 'buy') {
      if (!existing) {
        positions.set(tx.coinId, {
          coinId: tx.coinId,
          symbol: tx.symbol,
          name: tx.name,
          amount: tx.amount,
          buyPrice: tx.priceUsd,
        });
      } else {
        const amount = existing.amount + tx.amount;
        existing.buyPrice =
          amount > 0
            ? (existing.buyPrice * existing.amount + tx.priceUsd * tx.amount) / amount
            : tx.priceUsd;
        existing.amount = amount;
      }
    } else if (existing) {
      const qty = Math.min(tx.amount, existing.amount);
      realized += (tx.priceUsd - existing.buyPrice) * qty - (tx.feeUsd ?? 0);
      existing.amount -= qty;
      if (existing.amount <= 1e-9) positions.delete(tx.coinId);
    }
  }

  return {
    holdings: [...positions.values()].map((p) => ({
      coinId: p.coinId,
      symbol: p.symbol,
      name: p.name,
      amount: Math.round(p.amount * 1e10) / 1e10,
      buyPrice: p.buyPrice,
      currency: 'usd',
    })),
    realizedPnlUsd: Math.round(realized * 100) / 100,
  };
}

export const usePortfolio = create<PortfolioState>()(
  persist(
    (set) => ({
      holdings: [],
      transactions: [],
      realizedPnlUsd: 0,
      add: (h) =>
        set((s) => {
          const existing = s.holdings.find((x) => x.coinId === h.coinId);
          const tx: Transaction = {
            id: uid(),
            coinId: h.coinId,
            symbol: h.symbol,
            name: h.name,
            type: 'buy',
            amount: h.amount,
            priceUsd: h.buyPrice,
            feeUsd: 0,
            at: Date.now(),
          };
          if (existing) {
            const amount = existing.amount + h.amount;
            // Weighted average cost; both prices are USD.
            const buyPrice =
              amount > 0
                ? (existing.buyPrice * existing.amount + h.buyPrice * h.amount) / amount
                : h.buyPrice;
            return {
              holdings: s.holdings.map((x) =>
                x.coinId === h.coinId
                  ? { ...x, amount, buyPrice, currency: h.currency ?? x.currency }
                  : x,
              ),
              transactions: [...s.transactions, tx],
            };
          }
          return {
            holdings: [...s.holdings, { ...h, currency: h.currency ?? 'usd' }],
            transactions: [...s.transactions, tx],
          };
        }),
      sell: (coinId, amount, priceUsd, feeUsd = 0) =>
        set((s) => {
          const holding = s.holdings.find((x) => x.coinId === coinId);
          if (!holding || !(amount > 0) || !(priceUsd > 0)) return s;
          const qty = Math.min(amount, holding.amount);
          const realized = (priceUsd - holding.buyPrice) * qty - feeUsd;
          const remaining = holding.amount - qty;
          return {
            holdings:
              remaining > 1e-9
                ? s.holdings.map((x) => (x.coinId === coinId ? { ...x, amount: remaining } : x))
                : s.holdings.filter((x) => x.coinId !== coinId),
            transactions: [
              ...s.transactions,
              {
                id: uid(),
                coinId,
                symbol: holding.symbol,
                name: holding.name,
                type: 'sell',
                amount: qty,
                priceUsd,
                feeUsd,
                at: Date.now(),
              },
            ],
            realizedPnlUsd: Math.round((s.realizedPnlUsd + realized) * 100) / 100,
          };
        }),
      update: (coinId, patch) =>
        set((s) => ({
          holdings: s.holdings.map((x) => (x.coinId === coinId ? { ...x, ...patch } : x)),
        })),
      remove: (coinId) =>
        set((s) => ({ holdings: s.holdings.filter((x) => x.coinId !== coinId) })),
      clear: () => set({ holdings: [], transactions: [], realizedPnlUsd: 0 }),
      importTransactions: (transactions) =>
        set(() => {
          const replayed = replayTransactions(transactions);
          return {
            transactions: [...transactions].sort((a, b) => a.at - b.at),
            holdings: replayed.holdings,
            realizedPnlUsd: replayed.realizedPnlUsd,
          };
        }),
    }),
    { name: 'cryptopulse.portfolio' },
  ),
);

interface AlertsState {
  alerts: PriceAlert[];
  add: (a: PriceAlert) => void;
  remove: (id: string) => void;
  markTriggered: (id: string) => void;
  reset: (id: string) => void;
  replaceAll: (alerts: PriceAlert[]) => void;
}

export const useAlerts = create<AlertsState>()(
  persist(
    (set) => ({
      alerts: [],
      add: (a) => set((s) => ({ alerts: [...s.alerts, a] })),
      remove: (id) => set((s) => ({ alerts: s.alerts.filter((x) => x.id !== id) })),
      markTriggered: (id) =>
        set((s) => ({ alerts: s.alerts.map((x) => (x.id === id ? { ...x, triggered: true } : x)) })),
      reset: (id) =>
        set((s) => ({
          alerts: s.alerts.map((x) => (x.id === id ? { ...x, triggered: false } : x)),
        })),
      replaceAll: (alerts) => set({ alerts }),
    }),
    { name: 'cryptopulse.alerts' },
  ),
);

export interface SettingsState {
  currency: Currency;
  theme: 'dark' | 'light';
  mode: Mode;
  language: Language;
  indicatorParams: IndicatorParams;
  serverAlerts: boolean;
  syncCode: string | null;
  lastSyncAt: number | null;
  /** Horizontal price levels per coin (the "drawing" tool). */
  priceLevels: Record<string, number[]>;
  setCurrency: (c: Currency) => void;
  setTheme: (t: 'dark' | 'light') => void;
  toggleTheme: () => void;
  setMode: (m: Mode) => void;
  toggleMode: () => void;
  setLanguage: (l: Language) => void;
  setIndicatorParams: (patch: Partial<IndicatorParams>) => void;
  setServerAlerts: (on: boolean) => void;
  setSyncCode: (code: string | null) => void;
  setLastSyncAt: (ts: number | null) => void;
  addPriceLevel: (coinId: string, price: number) => void;
  removePriceLevel: (coinId: string, price: number) => void;
}

const NO_PRICE_LEVELS: number[] = [];

/**
 * Stable selector for a coin's drawn price levels. Returning a fresh `[]` from
 * a zustand selector makes the store snapshot change on every render, which
 * React turns into an infinite update loop.
 */
export function selectPriceLevels(coinId: string) {
  return (s: SettingsState) => s.priceLevels[coinId] ?? NO_PRICE_LEVELS;
}

/** Apply a theme to <html> so both Tailwind dark: variants and our CSS vars react. */
export function applyTheme(theme: 'dark' | 'light') {
  const root = document.documentElement;
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
}

/** Persisted-state migration: old installs have no mode/language/params. */
export function migrateSettings(persisted: unknown): Partial<SettingsState> {
  const state = (persisted ?? {}) as Partial<SettingsState>;
  return {
    ...state,
    currency:
      state.currency === 'idr' || state.currency === 'eur' || state.currency === 'usd'
        ? state.currency
        : 'usd',
    theme: state.theme === 'light' ? 'light' : 'dark',
    mode: state.mode === 'advanced' ? 'advanced' : 'simple',
    language: state.language === 'en' ? 'en' : 'id',
    indicatorParams: normalizeIndicatorParams(state.indicatorParams),
    serverAlerts: state.serverAlerts === true,
    syncCode: typeof state.syncCode === 'string' ? state.syncCode : null,
    lastSyncAt: typeof state.lastSyncAt === 'number' ? state.lastSyncAt : null,
    priceLevels:
      state.priceLevels && typeof state.priceLevels === 'object' ? state.priceLevels : {},
  };
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      currency: 'usd',
      theme: 'dark',
      mode: 'simple',
      language: 'id',
      indicatorParams: DEFAULT_INDICATOR_PARAMS,
      serverAlerts: false,
      syncCode: null,
      lastSyncAt: null,
      priceLevels: {},
      setCurrency: (currency) => set({ currency }),
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
      },
      toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
      setMode: (mode) => set({ mode }),
      toggleMode: () => get().setMode(get().mode === 'simple' ? 'advanced' : 'simple'),
      setLanguage: (language) => set({ language }),
      setIndicatorParams: (patch) =>
        set((s) => ({
          indicatorParams: normalizeIndicatorParams({ ...s.indicatorParams, ...patch }),
        })),
      setServerAlerts: (serverAlerts) => set({ serverAlerts }),
      setSyncCode: (syncCode) => set({ syncCode }),
      setLastSyncAt: (lastSyncAt) => set({ lastSyncAt }),
      addPriceLevel: (coinId, price) =>
        set((s) => {
          if (!(price > 0)) return s;
          const existing = s.priceLevels[coinId] ?? [];
          if (existing.some((p) => Math.abs(p - price) / price < 1e-6)) return s;
          return {
            priceLevels: {
              ...s.priceLevels,
              [coinId]: [...existing, price].sort((a, b) => a - b).slice(-20),
            },
          };
        }),
      removePriceLevel: (coinId, price) =>
        set((s) => ({
          priceLevels: {
            ...s.priceLevels,
            [coinId]: (s.priceLevels[coinId] ?? []).filter((p) => p !== price),
          },
        })),
    }),
    {
      name: 'cryptopulse.settings',
      version: 3,
      migrate: (persisted) => migrateSettings(persisted) as SettingsState,
    },
  ),
);
