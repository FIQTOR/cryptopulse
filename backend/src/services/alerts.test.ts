import { describe, expect, it } from 'vitest';
import { AlertStore } from './alertsStore.js';
import { shouldTrigger } from './alertWatcher.js';
import type { ServerAlert } from '../types.js';

const device = 'test-device-12345';

function alert(overrides: Partial<ServerAlert> = {}): ServerAlert {
  return {
    id: 'alert-12345678',
    device,
    coinId: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    direction: 'above',
    targetUsd: 100_000,
    currency: 'usd',
    createdAt: 1_700_000_000_000,
    armed: true,
    lastTriggeredAt: null,
    lastPriceUsd: null,
    ...overrides,
  };
}

describe('AlertStore', () => {
  it('persists, updates and deletes alerts per device', () => {
    const store = new AlertStore(':memory:');
    store.upsertAlert(device, alert());
    expect(store.listAlerts(device)).toHaveLength(1);

    store.upsertAlert(device, alert({ targetUsd: 120_000 }));
    expect(store.listAlerts(device)[0].targetUsd).toBe(120_000);

    store.markTriggered('alert-12345678', 121_000, 1_700_000_100_000);
    const updated = store.listAlerts(device)[0];
    expect(updated.lastTriggeredAt).toBe(1_700_000_100_000);
    expect(updated.lastPriceUsd).toBe(121_000);

    expect(store.counts()).toMatchObject({ total: 1, active: 1, devices: 1 });

    // A different device cannot delete or hijack it.
    store.deleteAlert('other-device-999', 'alert-12345678');
    expect(store.listAlerts(device)).toHaveLength(1);

    store.deleteAlert(device, 'alert-12345678');
    expect(store.listAlerts(device)).toHaveLength(0);
    store.close();
  });

  it('replaces alerts in bulk for a device only', () => {
    const store = new AlertStore(':memory:');
    store.upsertAlert(device, alert());
    store.replaceAlerts(
      device,
      [alert({ id: 'alert-aaaaaaaa', coinId: 'ethereum', symbol: 'ETH' })],
    );
    const list = store.listAlerts(device);
    expect(list).toHaveLength(1);
    expect(list[0].coinId).toBe('ethereum');
    store.close();
  });

  it('versions sync snapshots and rejects stale writes', () => {
    const store = new AlertStore(':memory:');
    const code = store.createSyncCode();
    expect(code).toMatch(/^[A-Z2-9]{10}$/);

    const first = store.putSync(code, { watchlist: ['bitcoin'] }, 0);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected success');
    expect(first.snapshot.version).toBe(1);
    expect(store.getSync(code)?.payload).toEqual({ watchlist: ['bitcoin'] });

    const stale = store.putSync(code, { watchlist: [] }, 0);
    expect(stale.ok).toBe(false);
    if (stale.ok) throw new Error('expected conflict');
    expect(stale.reason).toBe('conflict');

    expect(store.putSync('NOSUCHCODE', {}, 0)).toMatchObject({
      ok: false,
      reason: 'not_found',
    });
    store.close();
  });

  it('stores and removes push subscriptions', () => {
    const store = new AlertStore(':memory:');
    store.savePushSub(device, {
      endpoint: 'https://push.example/abc',
      keys: { p256dh: 'p', auth: 'a' },
    });
    expect(store.pushCount(device)).toBe(1);
    expect(store.listPushSubs(device)[0].endpoint).toBe('https://push.example/abc');
    store.deletePushSub('https://push.example/abc');
    expect(store.pushCount(device)).toBe(0);
    store.close();
  });
});

describe('shouldTrigger', () => {
  it('fires only when the price crosses the target', () => {
    expect(shouldTrigger(alert({ lastPriceUsd: 99_000 }), 100_000)).toBe(true);
    expect(shouldTrigger(alert({ lastPriceUsd: 100_000 }), 101_000)).toBe(false);
    expect(
      shouldTrigger(alert({ direction: 'below', lastPriceUsd: 101_000 }), 99_000),
    ).toBe(true);
    expect(
      shouldTrigger(alert({ direction: 'below', lastPriceUsd: 99_000 }), 98_000),
    ).toBe(false);
  });

  it('never fires without a seeded previous price', () => {
    expect(shouldTrigger(alert({ lastPriceUsd: null }), 200_000)).toBe(false);
    expect(shouldTrigger(alert({ lastPriceUsd: 1 }), 0)).toBe(false);
  });
});
