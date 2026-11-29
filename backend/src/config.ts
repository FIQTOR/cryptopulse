import 'dotenv/config';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.floor(n), min), max);
}

function csv(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Accept `true`, `1`, a hop count, or a comma-separated proxy list. */
function trustProxy(value: string | undefined): boolean | number | string {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return 1;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : value;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return !['false', '0', 'no', 'off'].includes(value.trim().toLowerCase());
}

const aiKey = (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY ?? '').trim();
const aiFlag = (process.env.AI_ENABLED ?? 'auto').trim().toLowerCase();
const aiDisabledByFlag = ['false', '0', 'no', 'off'].includes(aiFlag);

const logLevel = (process.env.LOG_LEVEL ?? 'info').toLowerCase();

const dataDir = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const vapidPublicKey = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
const vapidPrivateKey = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
const telegramToken = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
const telegramChatId = (process.env.TELEGRAM_CHAT_ID ?? '').trim();

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: int(process.env.PORT, 8787, 1, 65535),
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  logLevel: (['debug', 'info', 'warn', 'error'].includes(logLevel) ? logLevel : 'info') as LogLevel,

  http: {
    // Short enough that a dead upstream cannot stall the whole request chain.
    timeoutMs: int(process.env.UPSTREAM_TIMEOUT_MS, 6000, 1000, 30_000),
  },

  rateLimit: {
    windowMs: 60_000,
    max: int(process.env.RATE_LIMIT_MAX, 240, 10, 100_000),
  },

  aiLimit: {
    windowMs: 60_000,
    max: int(process.env.AI_RATE_LIMIT_MAX, 8, 1, 100),
  },

  coingecko: {
    apiKey: (process.env.COINGECKO_API_KEY ?? '').trim(),
    proApiKey: (process.env.COINGECKO_PRO_API_KEY ?? '').trim(),
    baseUrl: process.env.COINGECKO_BASE_URL ?? 'https://api.coingecko.com/api/v3',
    proBaseUrl: process.env.COINGECKO_PRO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3',
  },

  binance: {
    // data-api.binance.vision / data-stream.binance.vision are Binance's public
    // market-data mirrors — reachable in more regions/networks than the main
    // domains and still free, no key. The relay rotates through this list when
    // an upstream fails.
    rest: process.env.BINANCE_REST_URL ?? 'https://data-api.binance.vision',
    wsUrls: csv(process.env.BINANCE_WS_URL, [
      'wss://data-stream.binance.vision/stream',
      'wss://stream.binance.com:9443/stream',
    ]),
    // Futures endpoints are optional: some networks block them. When they are
    // reachable we add funding/OI history and long-short ratio; otherwise the
    // derivatives panel falls back to CoinGecko's aggregate snapshot.
    futuresRest: (process.env.BINANCE_FUTURES_REST ?? 'https://fapi.binance.com').replace(/\/$/, ''),
  },

  cache: {
    pricesTtl: int(process.env.CACHE_TTL_PRICES, 30, 5, 3600),
    coinTtl: int(process.env.CACHE_TTL_COIN, 60, 5, 3600),
    chartTtl: int(process.env.CACHE_TTL_CHART, 300, 10, 86_400),
    newsTtl: int(process.env.CACHE_TTL_NEWS, 600, 30, 86_400),
    analysisTtl: int(process.env.CACHE_TTL_ANALYTICS, 120, 10, 3600),
  },

  corsOrigins: csv(process.env.CORS_ORIGINS, [
    'http://localhost:5173',
    'http://localhost:4173',
  ]),

  ai: {
    enabled: aiKey.length > 0 && !aiDisabledByFlag,
    requested: aiFlag,
    apiKey: aiKey,
    // Model is configurable: the analytics prompts only rely on plain text
    // generation, so any Gemini Flash model works.
    model: (process.env.GEMINI_MODEL ?? 'gemini-3.8-flash').trim(),
    fallbackModel: (process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-2.5-flash').trim(),
    baseUrl: (process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, ''),
    timeoutMs: int(process.env.GEMINI_TIMEOUT_MS, 30_000, 2000, 60_000),
    maxOutputTokens: int(process.env.GEMINI_MAX_OUTPUT_TOKENS, 1200, 128, 8192),
    ttl: int(process.env.CACHE_TTL_AI, 600, 30, 86_400),
    defaultLanguage: (process.env.AI_LANGUAGE ?? 'id') === 'en' ? 'en' : 'id',
  },

  dataDir,
  alerts: {
    enabled: bool(process.env.ALERTS_ENABLED, true),
    dbPath: process.env.ALERT_DB_PATH ?? path.join(dataDir, 'cryptopulse.db'),
    checkMs: int(process.env.ALERT_CHECK_MS, 60_000, 15_000, 3_600_000),
    cooldownMs: int(process.env.ALERT_COOLDOWN_MS, 300_000, 10_000, 86_400_000),
    maxPerDevice: int(process.env.ALERT_MAX_PER_DEVICE, 100, 1, 500),
    telegramToken,
    telegramChatId,
    webhookUrl: (process.env.ALERT_WEBHOOK_URL ?? '').trim(),
    vapidPublicKey,
    vapidPrivateKey,
    vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:alerts@cryptopulse.local',
    pushEnabled: Boolean(vapidPublicKey && vapidPrivateKey),
    telegramEnabled: Boolean(telegramToken && telegramChatId),
    webhookEnabled: Boolean(process.env.ALERT_WEBHOOK_URL),
  },

  serveStatic: bool(process.env.SERVE_STATIC, process.env.NODE_ENV === 'production'),
  staticDir: process.env.STATIC_DIR ?? path.resolve(process.cwd(), '../frontend/dist'),

  metrics: {
    enabled: bool(process.env.METRICS_ENABLED, true),
  },
} as const;

export type AiConfig = typeof config.ai;

/** Human-readable reason why AI is off, used by `/api/ai/status`. */
export function aiDisabledReason(): string | null {
  if (aiDisabledByFlag) return 'AI_DISABLED';
  if (!aiKey) return 'MISSING_GEMINI_API_KEY';
  return null;
}

/** Any configured delivery channel? The watcher is pointless without one. */
export function alertChannels() {
  return {
    telegram: config.alerts.telegramEnabled,
    webhook: config.alerts.webhookEnabled,
    push: config.alerts.pushEnabled,
    any: config.alerts.telegramEnabled || config.alerts.webhookEnabled || config.alerts.pushEnabled,
  };
}
