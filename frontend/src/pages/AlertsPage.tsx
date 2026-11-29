import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, BellRing, Radio, RotateCcw, Send, Smartphone, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAlerts, useSettings } from '../lib/store';
import { Card, EmptyState } from '../components/ui';
import { formatCurrency } from '../lib/format';
import { toUsd, useFxRates } from '../hooks/useFxRates';
import { useT } from '../lib/i18n';
import { clsx } from 'clsx';
import type { Currency } from '../lib/types';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function AlertsPage() {
  const t = useT();
  const currency = useSettings((s) => s.currency);
  const serverAlertsOn = useSettings((s) => s.serverAlerts);
  const setServerAlerts = useSettings((s) => s.setServerAlerts);
  const rates = useFxRates();
  const { alerts, add, remove, reset, replaceAll } = useAlerts();
  const [form, setForm] = useState({
    coinId: '',
    target: '',
    direction: 'above' as 'above' | 'below',
  });
  const [perm, setPerm] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'denied',
  );
  const [pushOn, setPushOn] = useState(false);
  const [msg, setMsg] = useState('');

  const marketsQ = useQuery({
    queryKey: ['markets', currency, 250],
    queryFn: ({ signal }) => api.markets(currency, 250, 1, { signal }),
    refetchInterval: 60_000,
  });
  const channelsQ = useQuery({
    queryKey: ['alert-channels'],
    queryFn: ({ signal }) => api.alertChannels({ signal }),
    retry: 0,
  });
  const serverQ = useQuery({
    queryKey: ['server-alerts'],
    queryFn: ({ signal }) => api.serverAlerts({ signal }),
    enabled: serverAlertsOn,
    retry: 0,
  });

  const meta = new Map((marketsQ.data ?? []).map((c) => [c.id, c]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const coin = meta.get(form.coinId.trim().toLowerCase());
    const target = Number(form.target);
    if (!form.coinId.trim() || !target) return;
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `alert-${Date.now()}`;
    const alert = {
      id,
      coinId: form.coinId.trim().toLowerCase(),
      symbol: coin?.symbol ?? form.coinId.slice(0, 4),
      name: coin?.name ?? form.coinId,
      target,
      currency,
      direction: form.direction,
      triggered: false,
      createdAt: Date.now(),
    };
    add(alert);

    if (serverAlertsOn) {
      try {
        await api.createServerAlert({
          id,
          coinId: alert.coinId,
          symbol: alert.symbol,
          name: alert.name,
          direction: alert.direction,
          targetUsd: toUsd(target, currency, rates),
          currency,
          createdAt: alert.createdAt,
        });
        await serverQ.refetch();
      } catch (err) {
        setMsg((err as Error).message);
      }
    }
    setForm({ coinId: '', target: '', direction: 'above' });
  }

  async function removeAlert(id: string) {
    remove(id);
    if (serverAlertsOn) {
      try {
        await api.deleteServerAlert(id);
        await serverQ.refetch();
      } catch {
        /* local removal already succeeded */
      }
    }
  }

  async function enableNotifications() {
    const p = await Notification.requestPermission();
    setPerm(p);
  }

  async function enablePush() {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        setMsg('Web Push butuh HTTPS dan service worker (build produksi).');
        return;
      }
      const key = await api.pushKey();
      if (!key.enabled || !key.publicKey) {
        setMsg('Web Push belum dikonfigurasi di server (VAPID keys kosong).');
        return;
      }
      const permission = await Notification.requestPermission();
      setPerm(permission);
      if (permission !== 'granted') return;
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key.publicKey) as unknown as BufferSource,
      });
      await api.subscribePush(sub.toJSON());
      setPushOn(true);
      setMsg('Push notification aktif.');
    } catch (err) {
      setMsg((err as Error).message);
    }
  }

  async function toggleServer(on: boolean) {
    setServerAlerts(on);
    if (on) {
      try {
        const list = await api.serverAlerts();
        const mapped = list.map((a) => ({
          id: a.id,
          coinId: a.coinId,
          symbol: a.symbol,
          name: a.name,
          target: a.targetUsd * (rates?.[a.currency] ?? 1),
          currency: a.currency,
          direction: a.direction,
          triggered: a.lastTriggeredAt != null,
          createdAt: a.createdAt,
        }));
        if (mapped.length > 0) replaceAll(mapped);
      } catch {
        /* keep local alerts */
      }
    }
  }

  function currentFor(alertCurrency: Currency | undefined, coinId: string): number | null {
    const coin = meta.get(coinId);
    if (!coin) return null;
    const usd = toUsd(coin.current_price, currency, rates);
    return usd * (rates?.[alertCurrency ?? 'usd'] ?? 1);
  }

  const channels = channelsQ.data;

  return (
    <div className="space-y-6">
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold">{t('alerts.title')}</div>
          <div className="flex flex-wrap gap-1 text-[11px]">
            {(['telegram', 'webhook', 'push'] as const).map((ch) => (
              <span
                key={ch}
                className={clsx(
                  'rounded border px-1.5 py-0.5',
                  channels?.[ch] ? 'border-up/40 bg-up/10 text-up' : 'border-[var(--color-border)] text-slate-500',
                )}
              >
                {ch}
              </span>
            ))}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] p-2 text-sm">
          <Radio size={14} className="text-accent" />
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={serverAlertsOn} onChange={(e) => void toggleServer(e.target.checked)} />
            {t('alerts.server')}
          </label>
          <span className="text-xs text-slate-500">{t('alerts.serverHint')}</span>
        </div>

        <form onSubmit={submit} className="flex flex-wrap gap-2">
          <input
            list="alert-coins"
            placeholder={t('alerts.coinId')}
            value={form.coinId}
            onChange={(e) => setForm({ ...form, coinId: e.target.value })}
            aria-label={t('alerts.coinId')}
            className="input"
          />
          <datalist id="alert-coins">
            {(marketsQ.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.symbol})
              </option>
            ))}
          </datalist>
          <select
            value={form.direction}
            onChange={(e) => setForm({ ...form, direction: e.target.value as 'above' | 'below' })}
            aria-label="Arah alert"
            className="input"
          >
            <option value="above">{t('alerts.above')}</option>
            <option value="below">{t('alerts.below')}</option>
          </select>
          <input
            type="number"
            step="any"
            min="0"
            placeholder={`${t('common.target')} (${currency.toUpperCase()})`}
            value={form.target}
            onChange={(e) => setForm({ ...form, target: e.target.value })}
            aria-label={`${t('common.target')} ${currency.toUpperCase()}`}
            className="input w-40"
          />
          <button type="submit" className="btn-accent">{t('alerts.create')}</button>
        </form>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          {perm !== 'granted' ? (
            <button onClick={enableNotifications} className="flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 hover:text-accent">
              <Bell size={12} /> {t('alerts.permission')}
            </button>
          ) : (
            <span className="text-up">notifications: granted</span>
          )}
          <button onClick={enablePush} className="flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 hover:text-accent">
            <Smartphone size={12} /> {pushOn ? 'Push active' : t('alerts.enablePush')}
          </button>
          <span>{t('alerts.localOnly')}</span>
        </div>
        {msg && <div className="mt-2 text-xs text-yellow-400">{msg}</div>}
      </Card>

      {alerts.length === 0 && (
        <EmptyState title={t('alerts.empty')} hint={t('alerts.emptyHint')} />
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {alerts.map((a) => {
          const alertCurrency = a.currency ?? 'usd';
          const now = currentFor(alertCurrency, a.coinId);
          return (
            <Card key={a.id} className={clsx('flex items-center gap-3', a.triggered && 'opacity-70')}>
              <div className={clsx('rounded-lg p-2', a.triggered ? 'bg-up/20 text-up' : 'bg-[var(--color-surface-2)] text-accent')}>
                {a.triggered ? <BellRing size={18} /> : <Bell size={18} />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {a.name} {a.direction === 'above' ? '≥' : '≤'}{' '}
                  {formatCurrency(a.target, alertCurrency)}
                </div>
                <div className="text-xs text-slate-400">
                  {t('common.current')}: {now === null ? '—' : formatCurrency(now, alertCurrency)} ·{' '}
                  {a.triggered ? t('common.triggered') : t('common.active')}
                </div>
              </div>
              {a.triggered && (
                <button type="button" onClick={() => reset(a.id)} aria-label={`Reset ${a.name}`} className="text-slate-500 hover:text-accent">
                  <RotateCcw size={15} />
                </button>
              )}
              <button type="button" onClick={() => void removeAlert(a.id)} aria-label={`Hapus ${a.name}`} className="text-slate-500 hover:text-down">
                <Trash2 size={15} />
              </button>
            </Card>
          );
        })}
      </div>

      {serverAlertsOn && (
        <Card>
          <div className="mb-2 flex items-center gap-2 font-semibold">
            <Send size={15} /> Server alerts
          </div>
          {serverQ.isLoading && <div className="text-sm text-slate-500">Loading…</div>}
          {serverQ.data && serverQ.data.length === 0 && (
            <div className="text-sm text-slate-500">Belum ada alert di server.</div>
          )}
          <div className="space-y-1 text-sm">
            {(serverQ.data ?? []).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)]/40 py-1">
                <span className="font-medium">{a.name}</span>
                <span className="text-slate-400">
                  {a.direction === 'above' ? '≥' : '≤'} {formatCurrency(a.targetUsd * (rates?.[a.currency] ?? 1), a.currency)}
                </span>
                <span className={clsx('text-xs', a.lastTriggeredAt ? 'text-up' : 'text-slate-500')}>
                  {a.lastTriggeredAt ? `triggered ${new Date(a.lastTriggeredAt).toLocaleString()}` : 'armed'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await api.deleteServerAlert(a.id);
                    await serverQ.refetch();
                  }}
                  className="ml-auto text-slate-500 hover:text-down"
                  aria-label={`Hapus server alert ${a.name}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
