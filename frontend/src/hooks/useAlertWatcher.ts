import { useEffect } from 'react';
import { useAlerts } from '../lib/store';
import { alertPriceInCurrency, isAlertHit } from '../lib/alerts';
import { formatCurrency } from '../lib/format';
import type { FxRates } from '../lib/types';

/**
 * Watches live ticks and fires a browser Notification (free Web Notifications
 * API) when a price alert target is crossed.
 *
 * Ticks are USDT (≈USD) while alert targets carry their own currency, so the
 * comparison converts through FX rates first.
 */
export function useAlertWatcher(
  ticks: Record<string, { price: number }>,
  rates?: Pick<FxRates, 'usd' | 'idr' | 'eur'>,
  /** Server alerts already deliver via push/Telegram; avoid duplicate popups. */
  notifyLocal = true,
) {
  const alerts = useAlerts((s) => s.alerts);
  const markTriggered = useAlerts((s) => s.markTriggered);

  useEffect(() => {
    for (const alert of alerts) {
      if (alert.triggered) continue;
      const tick = ticks[`${alert.symbol.toUpperCase()}USDT`];
      if (!tick) continue;

      if (!isAlertHit(alert, tick.price, rates)) continue;

      markTriggered(alert.id);
      const currency = alert.currency ?? 'usd';
      const current = alertPriceInCurrency(alert, tick.price, rates);

      if (
        notifyLocal &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        new Notification(`🔔 ${alert.name} alert`, {
          body: `${alert.name} ${alert.direction === 'above' ? 'di atas' : 'di bawah'} ${formatCurrency(
            alert.target,
            currency,
          )} (sekarang ${formatCurrency(current, currency)})`,
        });
      }
    }
  }, [ticks, alerts, markTriggered, rates, notifyLocal]);
}
