import { alertChannels, config } from '../config.js';
import { log } from '../log.js';
import { getMarkets } from './markets.js';
import { alertStore } from './alertsStore.js';
import { notifyAlert } from './notify.js';
import type { ServerAlert } from '../types.js';

/**
 * Server-side alert watcher.
 *
 * The browser watcher is instant but only runs while the tab is open. This loop
 * checks prices every minute and sends Telegram/webhook/Web Push, so alerts
 * still fire when CryptoPulse is closed (as long as the backend runs).
 *
 * Trigger semantics are crossing-based: an "above" alert fires when the price
 * moves from below the target to at/above it, not on every poll while it stays
 * above. That makes repeated notifications impossible without extra state.
 */

export function shouldTrigger(alert: ServerAlert, priceUsd: number): boolean {
  if (!(priceUsd > 0)) return false;
  if (alert.lastPriceUsd === null || alert.lastPriceUsd === undefined) return false;
  const target = alert.targetUsd;
  if (!(target > 0)) return false;
  const previous = alert.lastPriceUsd;
  if (alert.direction === 'above') return previous < target && priceUsd >= target;
  return previous > target && priceUsd <= target;
}

export async function runAlertCheck(now = Date.now()): Promise<{ checked: number; fired: number }> {
  if (!config.alerts.enabled || !alertChannels().any) return { checked: 0, fired: 0 };

  const alerts = alertStore.listActive(200);
  if (alerts.length === 0) return { checked: 0, fired: 0 };

  const ids = [...new Set(alerts.map((a) => a.coinId))].slice(0, 50);
  let prices: Map<string, number>;
  try {
    const markets = await getMarkets('usd', Math.max(ids.length, 1), 1, ids);
    prices = new Map(markets.data.map((c) => [c.id, c.current_price]));
  } catch (err) {
    log.warn('alert check skipped: prices unavailable', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { checked: alerts.length, fired: 0 };
  }

  let fired = 0;
  for (const alert of alerts) {
    const price = prices.get(alert.coinId);
    if (!(price && price > 0)) continue;

    if (alert.lastPriceUsd === null) {
      alertStore.updatePrice(alert.id, price);
      continue;
    }

    if (!shouldTrigger(alert, price)) {
      alertStore.updatePrice(alert.id, price);
      continue;
    }

    const last = alert.lastTriggeredAt ?? 0;
    if (now - last < config.alerts.cooldownMs) {
      alertStore.updatePrice(alert.id, price);
      continue;
    }

    try {
      const sent = await notifyAlert(alert, price);
      alertStore.markTriggered(alert.id, price, now);
      fired++;
      log.info('alert triggered', {
        id: alert.id,
        coin: alert.coinId,
        targetUsd: alert.targetUsd,
        priceUsd: price,
        sent,
      });
    } catch (err) {
      log.error('alert delivery failed', {
        id: alert.id,
        error: err instanceof Error ? err.message : String(err),
      });
      alertStore.markTriggered(alert.id, price, now);
    }
  }

  return { checked: alerts.length, fired };
}

let timer: NodeJS.Timeout | null = null;

export function startAlertWatcher(): () => void {
  if (!config.alerts.enabled) {
    log.info('alert watcher disabled');
    return () => {};
  }
  const channels = alertChannels();
  if (!channels.any) {
    log.info('alert watcher idle: no delivery channel configured', {
      telegram: channels.telegram,
      webhook: channels.webhook,
      push: channels.push,
    });
    return () => {};
  }
  if (timer) return () => stop();
  timer = setInterval(() => {
    void runAlertCheck();
  }, config.alerts.checkMs);
  timer.unref?.();
  log.info('alert watcher started', {
    checkMs: config.alerts.checkMs,
    channels,
  });

  // Seed last prices after startup so the first real move is detectable, but
  // do not scan synchronously while the server is still binding ports.
  const seed = setTimeout(() => void runAlertCheck(), 15_000);
  seed.unref?.();

  return () => stop();
}

function stop(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info('alert watcher stopped');
  }
}
