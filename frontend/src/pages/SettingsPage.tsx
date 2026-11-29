import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, KeyRound, RefreshCw, Trash2, Upload } from 'lucide-react';
import { api } from '../lib/api';
import {
  useAlerts,
  usePortfolio,
  useSettings,
  useWatchlist,
} from '../lib/store';
import { Card, Skeleton } from '../components/ui';
import { useT } from '../lib/i18n';
import { copyText, downloadJson } from '../lib/export';
import { normalizeIndicatorParams, type IndicatorParams } from '../lib/indicatorsConfig';
import type { Currency, Holding, Language, Mode, PriceAlert, Transaction } from '../lib/types';
import { clsx } from 'clsx';

interface BackupPayload {
  version?: number;
  exportedAt?: number;
  watchlist?: string[];
  portfolio?: {
    holdings?: Holding[];
    transactions?: Transaction[];
    realizedPnlUsd?: number;
  };
  alerts?: PriceAlert[];
  settings?: {
    currency?: Currency;
    theme?: 'dark' | 'light';
    mode?: Mode;
    language?: Language;
    indicatorParams?: Partial<IndicatorParams>;
    serverAlerts?: boolean;
    priceLevels?: Record<string, number[]>;
  };
}

const PARAM_FIELDS: Array<{ key: keyof IndicatorParams; label: string; min: number; max: number }> = [
  { key: 'smaFast', label: 'SMA fast', min: 2, max: 200 },
  { key: 'smaSlow', label: 'SMA slow', min: 3, max: 400 },
  { key: 'ema', label: 'EMA', min: 5, max: 400 },
  { key: 'bbPeriod', label: 'BB period', min: 5, max: 100 },
  { key: 'bbMult', label: 'BB mult', min: 1, max: 5 },
  { key: 'rsi', label: 'RSI', min: 2, max: 50 },
  { key: 'macdFast', label: 'MACD fast', min: 2, max: 100 },
  { key: 'macdSlow', label: 'MACD slow', min: 3, max: 200 },
  { key: 'macdSignal', label: 'MACD signal', min: 2, max: 100 },
];

export function SettingsPage() {
  const t = useT();
  const settings = useSettings();
  const watchlist = useWatchlist((s) => s.ids);
  const portfolio = usePortfolio();
  const alerts = useAlerts();
  const [message, setMessage] = useState('');
  const [code, setCode] = useState(settings.syncCode ?? '');
  const [busy, setBusy] = useState(false);

  const statusQ = useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => api.status({ signal }),
    refetchInterval: 30_000,
    retry: 0,
  });
  const channelsQ = useQuery({
    queryKey: ['alert-channels'],
    queryFn: ({ signal }) => api.alertChannels({ signal }),
    retry: 0,
  });
  const metricsQ = useQuery({
    queryKey: ['metrics'],
    queryFn: ({ signal }) => api.metrics({ signal }),
    refetchInterval: 60_000,
    retry: 0,
  });

  const buildPayload = (): BackupPayload => ({
    version: 1,
    exportedAt: Date.now(),
    watchlist,
    portfolio: {
      holdings: portfolio.holdings,
      transactions: portfolio.transactions,
      realizedPnlUsd: portfolio.realizedPnlUsd,
    },
    alerts: alerts.alerts,
    settings: {
      currency: settings.currency,
      theme: settings.theme,
      mode: settings.mode,
      language: settings.language,
      indicatorParams: settings.indicatorParams,
      serverAlerts: settings.serverAlerts,
      priceLevels: settings.priceLevels,
    },
  });

  const applyPayload = (data: BackupPayload) => {
    if (Array.isArray(data.watchlist)) {
      useWatchlist.setState({ ids: data.watchlist.filter((id) => typeof id === 'string') });
    }
    const portfolioData = data.portfolio;
    if (portfolioData) {
      if (Array.isArray(portfolioData.transactions) && portfolioData.transactions.length > 0) {
        usePortfolio.getState().importTransactions(portfolioData.transactions);
      } else if (Array.isArray(portfolioData.holdings)) {
        usePortfolio.setState({
          holdings: portfolioData.holdings,
          realizedPnlUsd: Number(portfolioData.realizedPnlUsd ?? 0),
        });
      }
    }
    if (Array.isArray(data.alerts)) useAlerts.getState().replaceAll(data.alerts);

    const s = data.settings;
    if (s) {
      if (s.currency === 'usd' || s.currency === 'idr' || s.currency === 'eur') {
        settings.setCurrency(s.currency);
      }
      if (s.theme === 'dark' || s.theme === 'light') settings.setTheme(s.theme);
      if (s.mode === 'simple' || s.mode === 'advanced') settings.setMode(s.mode);
      if (s.language === 'id' || s.language === 'en') settings.setLanguage(s.language);
      if (s.indicatorParams) settings.setIndicatorParams(normalizeIndicatorParams(s.indicatorParams));
      if (typeof s.serverAlerts === 'boolean') settings.setServerAlerts(s.serverAlerts);
      if (s.priceLevels && typeof s.priceLevels === 'object') {
        useSettings.setState({ priceLevels: s.priceLevels });
      }
    }
  };

  const createCode = async () => {
    setBusy(true);
    try {
      const { code: newCode } = await api.createSync();
      setCode(newCode);
      settings.setSyncCode(newCode);
      setMessage('Kode sync dibuat. Unggah data untuk menyimpannya.');
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    if (!code.trim()) return;
    setBusy(true);
    try {
      const snapshot = await api.getSync(code.trim());
      const saved = await api.putSync(code.trim(), buildPayload(), snapshot.version);
      settings.setSyncCode(code.trim());
      settings.setLastSyncAt(saved.updatedAt);
      setMessage('Data berhasil diunggah.');
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pull = async () => {
    if (!code.trim()) return;
    setBusy(true);
    try {
      const snapshot = await api.getSync(code.trim());
      if (!snapshot.payload || typeof snapshot.payload !== 'object') {
        setMessage('Backup masih kosong.');
        return;
      }
      applyPayload(snapshot.payload as BackupPayload);
      settings.setSyncCode(code.trim());
      settings.setLastSyncAt(Date.now());
      setMessage('Data berhasil ditarik dari server.');
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      applyPayload(JSON.parse(text) as BackupPayload);
      setMessage('Backup berhasil diimpor.');
    } catch (err) {
      setMessage(`Gagal impor: ${(err as Error).message}`);
    }
  };

  const clearLocal = () => {
    if (!window.confirm('Hapus watchlist, portfolio, alert, dan level harga lokal?')) return;
    useWatchlist.setState({ ids: [] });
    usePortfolio.getState().clear();
    useAlerts.setState({ alerts: [] });
    useSettings.setState({ priceLevels: {}, syncCode: null, lastSyncAt: null });
    setCode('');
    setMessage('Data lokal dihapus.');
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t('settings.title')}</h1>
      {message && (
        <Card className="border-accent/40 bg-accent/5 py-2 text-sm text-slate-300">{message}</Card>
      )}

      <Card>
        <div className="mb-3 font-semibold">{t('settings.appearance')}</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs text-slate-400">
            <span className="mb-1 block">{t('common.language')}</span>
            <select className="input w-full" value={settings.language} onChange={(e) => settings.setLanguage(e.target.value as Language)}>
              <option value="id">Bahasa Indonesia</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="text-xs text-slate-400">
            <span className="mb-1 block">{t('common.theme')}</span>
            <select className="input w-full" value={settings.theme} onChange={(e) => settings.setTheme(e.target.value as 'dark' | 'light')}>
              <option value="dark">{t('common.dark')}</option>
              <option value="light">{t('common.light')}</option>
            </select>
          </label>
          <label className="text-xs text-slate-400">
            <span className="mb-1 block">{t('common.currency')}</span>
            <select className="input w-full" value={settings.currency} onChange={(e) => settings.setCurrency(e.target.value as Currency)}>
              <option value="usd">USD</option>
              <option value="idr">IDR</option>
              <option value="eur">EUR</option>
            </select>
          </label>
          <label className="text-xs text-slate-400">
            <span className="mb-1 block">Mode</span>
            <select className="input w-full" value={settings.mode} onChange={(e) => settings.setMode(e.target.value as Mode)}>
              <option value="simple">{t('common.simple')}</option>
              <option value="advanced">{t('common.advanced')}</option>
            </select>
          </label>
        </div>
      </Card>

      <Card>
        <div className="mb-3 font-semibold">{t('settings.chartParams')}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {PARAM_FIELDS.map((f) => (
            <label key={f.key} className="text-xs text-slate-400">
              <span className="mb-1 block">{f.label}</span>
              <input
                type="number"
                min={f.min}
                max={f.max}
                value={settings.indicatorParams[f.key]}
                onChange={(e) => settings.setIndicatorParams({ [f.key]: Number(e.target.value) })}
                className="input w-full"
              />
            </label>
          ))}
        </div>
      </Card>

      <Card>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold">{t('settings.alertsServer')}</span>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.serverAlerts}
              onChange={(e) => settings.setServerAlerts(e.target.checked)}
            />
            {settings.serverAlerts ? t('common.on') : t('common.off')}
          </label>
        </div>
        <p className="text-xs text-slate-500">{t('alerts.serverHint')}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {(['telegram', 'webhook', 'push'] as const).map((ch) => (
            <span
              key={ch}
              className={clsx(
                'rounded border px-2 py-1',
                channelsQ.data?.[ch]
                  ? 'border-up/40 bg-up/10 text-up'
                  : 'border-[var(--color-border)] text-slate-500',
              )}
            >
              {t(`alerts.${ch}` as 'alerts.telegram' | 'alerts.webhook' | 'alerts.push')}:{' '}
              {channelsQ.data?.[ch] ? 'on' : 'off'}
            </span>
          ))}
        </div>
      </Card>

      <Card>
        <div className="mb-3 font-semibold">{t('settings.cloudSync')}</div>
        <p className="mb-2 text-xs text-slate-500">{t('settings.syncNote')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input w-48 font-mono uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCDEFGHJK"
            aria-label={t('settings.syncCode')}
          />
          <button type="button" onClick={createCode} disabled={busy} className="btn-accent flex items-center gap-1 disabled:opacity-40">
            <KeyRound size={14} /> {t('settings.createCode')}
          </button>
          <button type="button" onClick={upload} disabled={busy || !code.trim()} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm disabled:opacity-40">
            <Upload size={14} /> {t('settings.push')}
          </button>
          <button type="button" onClick={pull} disabled={busy || !code.trim()} className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm disabled:opacity-40">
            <RefreshCw size={14} /> {t('settings.pull')}
          </button>
          <button
            type="button"
            onClick={async () => {
              if (code) {
                await copyText(code);
                setMessage(t('common.copied'));
              }
            }}
            className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1.5 text-xs"
          >
            <Copy size={12} /> {t('common.copy')}
          </button>
        </div>
        {settings.lastSyncAt && (
          <div className="mt-2 text-xs text-slate-500">
            {t('settings.lastSync')}: {new Date(settings.lastSyncAt).toLocaleString()}
          </div>
        )}
      </Card>

      <Card>
        <div className="mb-3 font-semibold">{t('settings.data')}</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadJson('cryptopulse-backup.json', buildPayload())}
            className="flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:text-accent"
          >
            <Download size={14} /> {t('settings.exportAll')}
          </button>
          <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:text-accent">
            <Upload size={14} /> {t('settings.importAll')}
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importFile(file);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={clearLocal}
            className="flex items-center gap-1 rounded-lg border border-down/40 px-3 py-1.5 text-sm text-down hover:bg-down/10"
          >
            <Trash2 size={14} /> {t('settings.clearData')}
          </button>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <span className="font-semibold">{t('settings.system')}</span>
          {statusQ.data && (
            <span className="text-xs text-slate-500">
              v{statusQ.data.version} · up {Math.floor(statusQ.data.uptime)}s
            </span>
          )}
        </div>
        {statusQ.isLoading && <Skeleton className="h-20" />}
        {statusQ.data && (
          <>
            <div className="grid gap-2 text-sm sm:grid-cols-3">
              <div className="rounded-lg border border-[var(--color-border)] p-2">
                <div className="text-xs text-slate-500">{t('settings.aiStatus')}</div>
                <div className="font-medium">{statusQ.data.ai.enabled ? statusQ.data.ai.model : statusQ.data.ai.reason}</div>
              </div>
              <div className="rounded-lg border border-[var(--color-border)] p-2">
                <div className="text-xs text-slate-500">Alerts</div>
                <div className="font-medium">{statusQ.data.alerts.active} active / {statusQ.data.alerts.total} total</div>
              </div>
              <div className="rounded-lg border border-[var(--color-border)] p-2">
                <div className="text-xs text-slate-500">Cache</div>
                <div className="font-medium">
                  {statusQ.data.cache.hits} hits · {statusQ.data.cache.misses} misses
                </div>
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left uppercase text-slate-500">
                  <tr>
                    <th className="py-1 font-normal">Source</th>
                    <th className="py-1 text-right font-normal">State</th>
                    <th className="py-1 text-right font-normal">Failures</th>
                  </tr>
                </thead>
                <tbody>
                  {statusQ.data.sources.map((s) => (
                    <tr key={s.name} className="border-t border-[var(--color-border)]/40">
                      <td className="py-1">{s.name}</td>
                      <td className={clsx('py-1 text-right', s.state === 'closed' ? 'text-up' : s.state === 'open' ? 'text-down' : 'text-yellow-400')}>
                        {s.state}
                      </td>
                      <td className="py-1 text-right">{s.failures}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {metricsQ.data && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-slate-500">{t('settings.metrics')}</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-[var(--color-surface-2)] p-2 text-[10px] leading-relaxed">
              {metricsQ.data}
            </pre>
          </details>
        )}
      </Card>
    </div>
  );
}
