import * as webpush from 'web-push';
import { config } from '../config.js';
import { log } from '../log.js';
import { incAlert } from '../metrics.js';
import { alertStore } from './alertsStore.js';
import type { ServerAlert } from '../types.js';

/**
 * Alert delivery. Every channel is optional and independent: a failing
 * Telegram call must never prevent a push notification (or vice versa).
 */

let vapidReady = false;

function initPush(): boolean {
  if (!config.alerts.pushEnabled) return false;
  if (vapidReady) return true;
  try {
    webpush.setVapidDetails(
      config.alerts.vapidSubject,
      config.alerts.vapidPublicKey,
      config.alerts.vapidPrivateKey,
    );
    vapidReady = true;
    return true;
  } catch (err) {
    log.error('web-push VAPID init failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

async function postJson(url: string, body: unknown): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

const usd = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

export function alertMessage(alert: ServerAlert, priceUsd: number): string {
  const dir = alert.direction === 'above' ? 'naik ke' : 'turun ke';
  return `🔔 ${alert.name} (${alert.symbol.toUpperCase()})\nHarga ${dir} ${usd(priceUsd)}\nTarget: ${usd(alert.targetUsd)}`;
}

export interface NotifyResult {
  telegram: boolean;
  webhook: boolean;
  push: number;
}

export async function notifyAlert(
  alert: ServerAlert,
  priceUsd: number,
): Promise<NotifyResult> {
  const result: NotifyResult = { telegram: false, webhook: false, push: 0 };
  const text = alertMessage(alert, priceUsd);

  if (config.alerts.telegramEnabled) {
    try {
      await postJson(
        `https://api.telegram.org/bot${config.alerts.telegramToken}/sendMessage`,
        {
          chat_id: config.alerts.telegramChatId,
          text,
          disable_web_page_preview: true,
        },
      );
      result.telegram = true;
      incAlert('telegram');
    } catch (err) {
      log.warn('telegram alert failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (config.alerts.webhookEnabled) {
    try {
      await postJson(config.alerts.webhookUrl, {
        type: 'price_alert',
        alert,
        priceUsd,
        message: text,
        at: Date.now(),
      });
      result.webhook = true;
      incAlert('webhook');
    } catch (err) {
      log.warn('webhook alert failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (initPush()) {
    const subs = alertStore.listPushSubs(alert.device);
    const payload = JSON.stringify({
      title: `CryptoPulse: ${alert.name}`,
      body: text,
      tag: `alert-${alert.id}`,
      url: `/coin/${alert.coinId}`,
    });
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
        );
        result.push++;
        incAlert('push');
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          alertStore.deletePushSub(sub.endpoint);
          log.info('pruned expired push subscription', { endpoint: sub.endpoint.slice(0, 60) });
        } else {
          log.warn('push alert failed', {
            status,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }

  return result;
}
