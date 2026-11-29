import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useSettings, useWatchlist } from '../lib/store';
import { CoinTable } from '../components/CoinTable';
import { EmptyState, Skeleton } from '../components/ui';
import { useT } from '../lib/i18n';

export function WatchlistPage() {
  const t = useT();
  const currency = useSettings((s) => s.currency);
  const ids = useWatchlist((s) => s.ids);

  const marketsQ = useQuery({
    queryKey: ['markets', currency],
    queryFn: () => api.markets(currency, 250),
    refetchInterval: 60_000,
  });

  if (marketsQ.isLoading) return <Skeleton className="h-96" />;
  const coins = (marketsQ.data ?? []).filter((c) => ids.includes(c.id));

  if (coins.length === 0)
    return <EmptyState title={t('watchlist.empty')} hint={t('watchlist.hint')} />;

  return <CoinTable coins={coins} currency={currency} title={t('watchlist.title')} live />;
}
