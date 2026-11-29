import { config } from './config.js';
import { log } from './log.js';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = 'api_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_HEADERS: Record<string, string> = {
  accept: 'application/json',
  'user-agent': 'CryptoPulse/1.1 (+https://github.com/FIQTOR/cryptopulse)',
};

export interface FetchOptions {
  timeoutMs?: number;
  headers?: Record<string, string>;
  accept?: string;
}

/**
 * fetch wrapper with timeout, JSON parsing, and error normalization.
 * Auto-attaches the CoinGecko demo/pro key when calling the CoinGecko host.
 */
export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const text = await fetchText(url, { ...options, accept: options.accept ?? 'application/json' });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(502, 'Upstream returned invalid JSON', 'upstream_invalid_json');
  }
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const headers: Record<string, string> = { ...DEFAULT_HEADERS, ...options.headers };
  if (options.accept) headers.accept = options.accept;

  const isCoinGecko = url.includes('coingecko.com');
  const isPro = url.includes('pro-api.coingecko.com');
  if (isCoinGecko) {
    const key = isPro ? config.coingecko.proApiKey : config.coingecko.apiKey;
    if (key) headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = key;
  }

  const timeoutMs = options.timeoutMs ?? config.http.timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers,
      signal: controller.signal,
      redirect: 'follow',
    });

    if (res.status === 429) {
      throw new ApiError(429, 'Upstream rate limit reached', 'upstream_rate_limited');
    }
    if (!res.ok) {
      throw new ApiError(res.status, `Upstream error ${res.status}`, 'upstream_error');
    }
    return await res.text();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === 'AbortError') {
      log.warn('upstream timeout', { timeoutMs });
      throw new ApiError(504, 'Upstream request timed out', 'upstream_timeout');
    }
    throw new ApiError(502, `Failed to reach upstream: ${(err as Error).message}`, 'upstream_unreachable');
  } finally {
    clearTimeout(timer);
  }
}
