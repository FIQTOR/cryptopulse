import type { FxRates, PriceAlert } from './types';

type Rates = Pick<FxRates, 'usd' | 'idr' | 'eur'>;

/**
 * Alerts are stored with the currency the target was entered in. Live ticks are
 * USDT (≈USD), so the comparison must convert the tick into the alert currency —
 * otherwise IDR/EUR alerts never fire.
 */
export function alertPriceInCurrency(
  alert: Pick<PriceAlert, 'currency'>,
  tickPriceUsd: number,
  rates?: Rates,
): number {
  const currency = alert.currency ?? 'usd';
  const rate = rates?.[currency] ?? 1;
  return tickPriceUsd * rate;
}

export function isAlertHit(
  alert: Pick<PriceAlert, 'target' | 'direction' | 'currency' | 'triggered'>,
  tickPriceUsd: number,
  rates?: Rates,
): boolean {
  if (alert.triggered) return false;
  const price = alertPriceInCurrency(alert, tickPriceUsd, rates);
  return alert.direction === 'above' ? price >= alert.target : price <= alert.target;
}
