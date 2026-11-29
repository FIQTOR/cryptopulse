import type {
  AiResult,
  AiStatus,
  AlertChannels,
  Analytics,
  ChartPoint,
  ChartRange,
  CoinDetail,
  CompareResult,
  Currency,
  Derivatives,
  FearGreed,
  FxRates,
  GlobalData,
  MarketCoin,
  MarketContext,
  NewsItem,
  OhlcCandle,
  OnchainGlobal,
  OnchainResult,
  PushKey,
  ServerAlert,
  SyncSnapshot,
  SystemStatus,
} from './types';

// During dev, Vite proxies /api -> backend. In production set VITE_API_URL.
const BASE = import.meta.env.VITE_API_URL ?? '';

interface RequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

const DEVICE_KEY = 'cryptopulse.device';

/** Anonymous device id used to scope server alerts and sync-free deliveries. */
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return 'server-render-device';
  }
}

function deviceOptions(options: RequestOptions = {}): RequestOptions {
  return {
    ...options,
    headers: { ...(options.headers ?? {}), 'x-device-id': getDeviceId() },
  };
}

async function request<T>(
  path: string,
  init: RequestInit,
  options: RequestOptions = {},
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    signal: options.signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      (body as { error?: string }).error ?? `Request failed (${res.status})`,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function get<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, { method: 'GET' }, options);
}

function post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) }, options);
}

function put<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, { method: 'PUT', body: JSON.stringify(body) }, options);
}

function del<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(
    path,
    { method: 'DELETE', ...(body !== undefined ? { body: JSON.stringify(body) } : {}) },
    options,
  );
}

export const api = {
  markets: (currency: Currency = 'usd', perPage = 100, page = 1, options?: RequestOptions) =>
    get<MarketCoin[]>(
      `/api/markets?currency=${currency}&per_page=${perPage}&page=${page}`,
      options,
    ),

  marketsByIds: (ids: string[], currency: Currency = 'usd', options?: RequestOptions) =>
    get<MarketCoin[]>(
      `/api/markets?currency=${currency}&ids=${encodeURIComponent(ids.join(','))}&per_page=${Math.min(
        ids.length,
        250,
      )}`,
      options,
    ),

  global: (currency: Currency = 'usd', options?: RequestOptions) =>
    get<GlobalData>(`/api/global?currency=${currency}`, options),

  fx: (options?: RequestOptions) => get<FxRates>('/api/fx', options),

  chart: (
    id: string,
    currency: Currency = 'usd',
    days: ChartRange = '7',
    options?: RequestOptions,
  ) => get<ChartPoint[]>(`/api/chart/${id}?currency=${currency}&days=${days}`, options),

  candles: (
    id: string,
    currency: Currency = 'usd',
    days: ChartRange = '7',
    options?: RequestOptions,
  ) => get<OhlcCandle[]>(`/api/chart/${id}?currency=${currency}&days=${days}&type=candle`, options),

  coin: (id: string, options?: RequestOptions) => get<CoinDetail>(`/api/coin/${id}`, options),

  analytics: (
    id: string,
    currency: Currency = 'usd',
    days: ChartRange = '30',
    options?: RequestOptions,
  ) => get<Analytics>(`/api/analytics/${id}?currency=${currency}&days=${days}`, options),

  derivatives: (id: string, options?: RequestOptions) =>
    get<Derivatives>(`/api/derivatives/${id}`, options),

  compare: (ids: string[], days: ChartRange = '30', options?: RequestOptions) =>
    get<CompareResult>(
      `/api/compare?ids=${encodeURIComponent(ids.join(','))}&days=${days}`,
      options,
    ),

  marketContext: (currency: Currency = 'usd', options?: RequestOptions) =>
    get<MarketContext>(`/api/market-context?currency=${currency}`, options),

  onchain: (id: string, days: ChartRange = '30', options?: RequestOptions) =>
    get<OnchainResult>(`/api/onchain/${id}?days=${days}`, options),

  onchainGlobal: (options?: RequestOptions) =>
    get<OnchainGlobal>('/api/onchain/global', options),

  search: (q: string, options?: RequestOptions) =>
    get<{
      coins: Array<{ id: string; name: string; symbol: string; thumb: string; market_cap_rank: number }>;
    }>(`/api/search?q=${encodeURIComponent(q)}`, options),

  fearGreed: (options?: RequestOptions) => get<FearGreed>('/api/fear-greed', options),

  // Backwards compatible: api.news({ signal }) and api.news('bitcoin', { signal }).
  news: (coinOrOptions?: string | RequestOptions, options?: RequestOptions) => {
    const coin = typeof coinOrOptions === 'string' ? coinOrOptions : undefined;
    const opts = typeof coinOrOptions === 'string' ? options : coinOrOptions;
    return get<NewsItem[]>(
      `/api/news${coin ? `?coin=${encodeURIComponent(coin)}` : ''}`,
      opts,
    );
  },

  status: (options?: RequestOptions) => get<SystemStatus>('/api/status', options),

  metrics: (options?: RequestOptions): Promise<string> =>
    fetch(`${BASE}/api/metrics`, { signal: options?.signal }).then((r) => r.text()),

  aiStatus: (options?: RequestOptions) => get<AiStatus>('/api/ai/status', options),

  aiAnalyze: (
    input: { coinId: string; currency: Currency; question?: string; lang?: 'id' | 'en' },
    options?: RequestOptions,
  ) => post<AiResult>('/api/ai/analyze', input, options),

  aiBrief: (currency: Currency, lang: 'id' | 'en' = 'id', options?: RequestOptions) =>
    post<AiResult>('/api/ai/brief', { currency, lang }, options),

  alertChannels: (options?: RequestOptions) =>
    get<AlertChannels>('/api/alerts/channels', options),

  serverAlerts: (options?: RequestOptions) =>
    get<ServerAlert[]>('/api/alerts', deviceOptions(options)),

  createServerAlert: (
    input: Omit<ServerAlert, 'armed' | 'lastTriggeredAt' | 'lastPriceUsd'>,
    options?: RequestOptions,
  ) => post<ServerAlert>('/api/alerts', input, deviceOptions(options)),

  deleteServerAlert: (id: string, options?: RequestOptions) =>
    del<void>(`/api/alerts/${encodeURIComponent(id)}`, undefined, deviceOptions(options)),

  importServerAlerts: (alerts: ServerAlert[], options?: RequestOptions) =>
    post<ServerAlert[]>('/api/alerts/import', { alerts }, deviceOptions(options)),

  pushKey: (options?: RequestOptions) => get<PushKey>('/api/push/key', options),

  subscribePush: (subscription: PushSubscriptionJSON, options?: RequestOptions) =>
    post<{ ok: boolean }>('/api/push/subscribe', { subscription }, deviceOptions(options)),

  unsubscribePush: (endpoint: string, options?: RequestOptions) =>
    del<void>('/api/push/subscribe', { endpoint }, deviceOptions(options)),

  createSync: (options?: RequestOptions) => post<{ code: string }>('/api/sync', {}, options),

  getSync: (code: string, options?: RequestOptions) =>
    get<SyncSnapshot>(`/api/sync/${encodeURIComponent(code)}`, options),

  putSync: (code: string, payload: unknown, version: number, options?: RequestOptions) =>
    put<SyncSnapshot>(`/api/sync/${encodeURIComponent(code)}`, { payload, version }, options),

  clientError: (payload: { message: string; stack?: string; url?: string }) => {
    try {
      void fetch(`${BASE}/api/client-errors`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* never let telemetry break the app */
    }
  },
};

/** WebSocket URL for live prices (proxied in dev). */
export function liveSocketUrl(): string {
  if (BASE) return BASE.replace(/^http/, 'ws') + '/ws';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}
