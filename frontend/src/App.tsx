import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useAlerts, useSettings } from './lib/store';
import { useLivePrices } from './hooks/useLivePrices';
import { useAlertWatcher } from './hooks/useAlertWatcher';
import { useFxRates } from './hooks/useFxRates';

const MarketsPage = lazy(() =>
  import('./pages/MarketsPage').then((m) => ({ default: m.MarketsPage })),
);
const WatchlistPage = lazy(() =>
  import('./pages/WatchlistPage').then((m) => ({ default: m.WatchlistPage })),
);
const PortfolioPage = lazy(() =>
  import('./pages/PortfolioPage').then((m) => ({ default: m.PortfolioPage })),
);
const AlertsPage = lazy(() =>
  import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })),
);
const NewsPage = lazy(() => import('./pages/NewsPage').then((m) => ({ default: m.NewsPage })));
const CoinPage = lazy(() => import('./pages/CoinPage').then((m) => ({ default: m.CoinPage })));
const ComparePage = lazy(() =>
  import('./pages/ComparePage').then((m) => ({ default: m.ComparePage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

export function App() {
  // Global alert watcher: subscribe to all alert symbols and compare in the
  // alert's own currency (tick prices are USDT).
  const alerts = useAlerts((s) => s.alerts);
  const serverAlerts = useSettings((s) => s.serverAlerts);
  const symbols = [...new Set(alerts.map((a) => a.symbol))];
  const rates = useFxRates();
  const { ticks } = useLivePrices(symbols);
  useAlertWatcher(ticks, rates, !serverAlerts);

  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<MarketsPage />} />
          <Route path="watchlist" element={<WatchlistPage />} />
          <Route path="portfolio" element={<PortfolioPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="news" element={<NewsPage />} />
          <Route path="compare" element={<ComparePage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="coin/:id" element={<CoinPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
