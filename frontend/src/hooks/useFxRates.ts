import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { Currency, FxRates } from '../lib/types';

/**
 * USD-based FX rates (cached ~1h by the backend).
 * Used to convert live USDT ticks (which are USD-pegged) into the
 * user's selected currency so labels and numbers always agree.
 */
export function useFxRates() {
  const q = useQuery({
    queryKey: ['fx'],
    queryFn: ({ signal }) => api.fx({ signal }),
    staleTime: 30 * 60_000,
    refetchInterval: 60 * 60_000,
  });
  return q.data;
}

/** Convert a USDT (≈USD) amount into the target currency. */
export function convertFromUsd(
  usd: number,
  currency: Currency,
  rates?: Pick<FxRates, 'usd' | 'idr' | 'eur'>,
): number {
  if (!rates) return usd; // best effort until rates load
  return usd * (rates[currency] ?? 1);
}

/** Convert an amount in `currency` back to USD (inverse of convertFromUsd). */
export function toUsd(
  value: number,
  currency: Currency,
  rates?: Pick<FxRates, 'usd' | 'idr' | 'eur'>,
): number {
  if (!rates) return value; // best effort until rates load
  const rate = rates[currency] ?? 1;
  return rate > 0 ? value / rate : value;
}
