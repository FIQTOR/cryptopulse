import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { alertChannels, config } from '../config.js';
import { cacheStats, cached, TTL } from '../cache.js';
import { breakerSnapshot } from '../circuit.js';
import { ApiError } from '../http.js';
import { log } from '../log.js';
import { incClientError, renderMetrics } from '../metrics.js';
import { computeAnalytics } from '../services/analytics.js';
import { aiStatus, analyzeCoin, marketBrief, type AiLanguage } from '../services/ai.js';
import { alertStore } from '../services/alertsStore.js';
import { getChartWithFallback, getOhlcWithFallback } from '../services/charts.js';
import { getCoinWithFallback } from '../services/coinDetail.js';
import { getCompare } from '../services/compare.js';
import { getDerivatives } from '../services/derivatives.js';
import { getFearGreed } from '../services/feargreed.js';
import { getFxRates } from '../services/fx.js';
import { getGlobalWithFallback } from '../services/global.js';
import { getMarketContext } from '../services/marketContext.js';
import { getMarkets } from '../services/markets.js';
import { detectCoins, getNews } from '../services/news.js';
import { getOnchain, getOnchainGlobal } from '../services/onchain.js';
import { searchCoins } from '../services/search.js';
import type {
  ChartRange,
  Currency,
  ServerAlert,
  Sourced,
} from '../types.js';

export const api = Router();
const VERSION = '1.2.0';

const VALID_CURRENCIES = new Set<Currency>(['usd', 'idr', 'eur']);
const VALID_RANGES = new Set<ChartRange>(['1', '7', '30', '90', '365', 'max']);
const COIN_ID = /^[a-z0-9][a-z0-9-]{0,63}$/i;
const DEVICE_ID = /^[a-z0-9_-]{8,64}$/i;
const SYNC_CODE = /^[A-Z2-9]{10}$/;
const ALERT_ID = /^[a-z0-9-]{8,64}$/i;

function currency(value: unknown): Currency {
  const s = String(value ?? 'usd').toLowerCase();
  if (!VALID_CURRENCIES.has(s as Currency)) {
    throw new ApiError(400, `Mata uang tidak valid: ${s}. Gunakan usd, idr, atau eur.`, 'invalid_currency');
  }
  return s as Currency;
}

function range(value: unknown, fallback: ChartRange = '30'): ChartRange {
  const s = String(value ?? fallback);
  if (!VALID_RANGES.has(s as ChartRange)) {
    throw new ApiError(400, `Rentang tidak valid: ${s}.`, 'invalid_range');
  }
  return s as ChartRange;
}

/** Strict integer parsing — prevents `?per_page=abc` from reaching upstreams as NaN. */
function intParam(
  value: unknown,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(400, `${name} harus bilangan bulat ${min}–${max}.`, 'invalid_param');
  }
  return n;
}

function coinId(value: unknown): string {
  const id = String(value ?? '').trim();
  if (!COIN_ID.test(id)) {
    throw new ApiError(400, 'ID koin tidak valid.', 'invalid_coin_id');
  }
  return id.toLowerCase();
}

function language(value: unknown): AiLanguage {
  return String(value ?? config.ai.defaultLanguage) === 'en' ? 'en' : 'id';
}

function idsParam(value: unknown): string[] | undefined {
  if (value === undefined || value === '') return undefined;
  const ids = String(value)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (ids.length === 0 || ids.length > 50 || ids.some((id) => !COIN_ID.test(id))) {
    throw new ApiError(400, 'Parameter ids tidak valid (maksimal 50 ID).', 'invalid_ids');
  }
  return [...new Set(ids)];
}

function compareIds(value: unknown): string[] {
  const ids = idsParam(value) ?? [];
  if (ids.length < 1) throw new ApiError(400, 'Minimal satu koin untuk dibandingkan.', 'invalid_ids');
  if (ids.length > 6) throw new ApiError(400, 'Maksimal 6 koin untuk dibandingkan.', 'too_many_ids');
  return ids;
}

/** Server alerts are scoped by an anonymous device id generated in the browser. */
function device(req: Request): string {
  const value = String(req.header('x-device-id') ?? '').trim();
  if (!DEVICE_ID.test(value)) {
    throw new ApiError(
      400,
      'Header X-Device-Id wajib diisi (8–64 karakter alfanumerik).',
      'missing_device_id',
    );
  }
  return value;
}

function send<T>(res: Response, payload: Sourced<T>) {
  res.set('X-Data-Source', payload.source);
  res.json(payload.data);
}

const h =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** AI calls are expensive/slow, so they get their own tighter bucket. */
const aiLimiter = rateLimit({
  windowMs: config.aiLimit.windowMs,
  limit: config.aiLimit.max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak permintaan AI. Coba lagi sebentar.', code: 'ai_rate_limited' },
});

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normaliseAlert(body: Record<string, unknown>): Omit<ServerAlert, 'device'> {
  const direction = body.direction === 'below' ? 'below' : 'above';
  const targetUsd = Number(body.targetUsd);
  if (!Number.isFinite(targetUsd) || targetUsd <= 0 || targetUsd > 1e15) {
    throw new ApiError(400, 'targetUsd harus angka positif.', 'invalid_target');
  }
  const coin = coinId(body.coinId);
  const symbol = String(body.symbol ?? coin.slice(0, 5)).toUpperCase().slice(0, 12);
  const name = String(body.name ?? coin).slice(0, 80);
  const id =
    typeof body.id === 'string' && ALERT_ID.test(body.id) ? body.id : randomUUID();
  const createdAt = Number.isFinite(Number(body.createdAt))
    ? Number(body.createdAt)
    : Date.now();

  return {
    id,
    coinId: coin,
    symbol,
    name,
    direction,
    targetUsd,
    currency: currency(body.currency),
    createdAt,
    armed: body.armed !== false,
    lastTriggeredAt: nullableNumber(body.lastTriggeredAt),
    lastPriceUsd: null,
  };
}

api.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'cryptopulse', version: VERSION, uptime: process.uptime(), ts: Date.now() });
});

api.get('/status', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    version: VERSION,
    uptime: process.uptime(),
    cache: cacheStats(),
    sources: breakerSnapshot(),
    ai: aiStatus(),
    alerts: { ...alertStore.counts(), channels: alertChannels() },
    static: config.serveStatic,
  });
});

api.get(
  '/global',
  h(async (req, res) => {
    send(res, await getGlobalWithFallback(currency(req.query.currency)));
  }),
);

api.get(
  '/markets',
  h(async (req, res) => {
    const cur = currency(req.query.currency);
    const perPage = intParam(req.query.per_page, 'per_page', 100, 1, 250);
    const page = intParam(req.query.page, 'page', 1, 1, 100);
    const ids = idsParam(req.query.ids);
    send(res, await getMarkets(cur, perPage, page, ids));
  }),
);

api.get(
  '/fx',
  h(async (_req, res) => {
    res.json(await getFxRates());
  }),
);

api.get(
  '/search',
  h(async (req, res) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ coins: [] });
      return;
    }
    if (q.length > 64) throw new ApiError(400, 'Kata kunci terlalu panjang.', 'invalid_query');
    send(res, await searchCoins(q));
  }),
);

api.get(
  '/coin/:id',
  h(async (req, res) => {
    send(res, await getCoinWithFallback(coinId(req.params.id)));
  }),
);

api.get(
  '/chart/:id',
  h(async (req, res) => {
    const id = coinId(req.params.id);
    const cur = currency(req.query.currency);
    const days = range(req.query.days, '7');
    const type = String(req.query.type ?? 'line');

    if (type === 'candle') send(res, await getOhlcWithFallback(id, cur, days));
    else if (type === 'line' || type === 'area') send(res, await getChartWithFallback(id, cur, days));
    else throw new ApiError(400, `Tipe chart tidak valid: ${type}.`, 'invalid_chart_type');
  }),
);

api.get(
  '/analytics/:id',
  h(async (req, res) => {
    const id = coinId(req.params.id);
    const cur = currency(req.query.currency);
    const days = range(req.query.days, '30');
    const analytics = await cached(`analytics:${id}:${cur}:${days}`, TTL.analysis, async () => {
      const payload = await getChartWithFallback(id, cur, days);
      return computeAnalytics(payload.data, days);
    });
    res.set('X-Data-Source', 'computed');
    res.json(analytics);
  }),
);

api.get(
  '/derivatives/:id',
  h(async (req, res) => {
    const result = await getDerivatives(coinId(req.params.id));
    res.set('X-Data-Source', result.source);
    res.json(result);
  }),
);

api.get(
  '/compare',
  h(async (req, res) => {
    const ids = compareIds(req.query.ids);
    const days = range(req.query.days, '30');
    const result = await getCompare(ids, days);
    res.set('X-Data-Source', result.source);
    res.json(result);
  }),
);

api.get(
  '/market-context',
  h(async (req, res) => {
    const result = await getMarketContext(currency(req.query.currency));
    res.set('X-Data-Source', result.source);
    res.json(result);
  }),
);

api.get(
  '/onchain/global',
  h(async (_req, res) => {
    res.set('X-Data-Source', 'defillama');
    res.json(await getOnchainGlobal());
  }),
);

api.get(
  '/onchain/:id',
  h(async (req, res) => {
    const result = await getOnchain(coinId(req.params.id), range(req.query.days, '30'));
    res.set('X-Data-Source', result.source);
    res.json(result);
  }),
);

api.get(
  '/fear-greed',
  h(async (_req, res) => {
    res.json(await getFearGreed());
  }),
);

api.get(
  '/news',
  h(async (req, res) => {
    const filter = req.query.coin ? coinId(req.query.coin) : null;

    // Annotate headlines with mentioned coins using the current top-100 table.
    // If markets are down, news still returns with sentiment and no coin tags.
    let coins: Array<{ id: string; name: string; symbol: string }> = [];
    try {
      const markets = await getMarkets('usd', 100);
      coins = markets.data.map((c) => ({ id: c.id, name: c.name, symbol: c.symbol }));
    } catch {
      /* news must not depend on markets */
    }

    const items = (await getNews()).map((n) => ({
      ...n,
      coins: detectCoins(`${n.title} ${n.body}`, coins),
    }));
    const filtered = filter ? items.filter((n) => n.coins.includes(filter)) : items;
    res.set('Cache-Control', 'public, max-age=60');
    res.json(filtered);
  }),
);

/* ------------------------------------------------------------------ */
/* Server-side alerts                                                  */
/* ------------------------------------------------------------------ */

api.get('/alerts/channels', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    ...alertChannels(),
    checkMs: config.alerts.checkMs,
    cooldownMs: config.alerts.cooldownMs,
    maxPerDevice: config.alerts.maxPerDevice,
    pushPublicKey: config.alerts.pushEnabled ? config.alerts.vapidPublicKey : null,
  });
});

api.get('/alerts', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(alertStore.listAlerts(device(req)));
});

api.post(
  '/alerts/import',
  h(async (req, res) => {
    const owner = device(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const list = Array.isArray(body.alerts) ? body.alerts : [];
    if (list.length > config.alerts.maxPerDevice) {
      throw new ApiError(
        400,
        `Maksimal ${config.alerts.maxPerDevice} alert per perangkat.`,
        'too_many_alerts',
      );
    }
    const normalised = list.map((item) => normaliseAlert((item ?? {}) as Record<string, unknown>));
    res.json(alertStore.replaceAlerts(owner, normalised.map((a) => ({ ...a, device: owner }))));
  }),
);

api.post(
  '/alerts',
  h(async (req, res) => {
    const owner = device(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = alertStore.listAlerts(owner);
    const alert = normaliseAlert(body);
    if (!existing.some((a) => a.id === alert.id) && existing.length >= config.alerts.maxPerDevice) {
      throw new ApiError(
        400,
        `Maksimal ${config.alerts.maxPerDevice} alert per perangkat.`,
        'too_many_alerts',
      );
    }
    res.status(201).json(alertStore.upsertAlert(owner, { ...alert, device: owner }));
  }),
);

api.delete(
  '/alerts/:id',
  h(async (req, res) => {
    const owner = device(req);
    if (!ALERT_ID.test(String(req.params.id))) {
      throw new ApiError(400, 'ID alert tidak valid.', 'invalid_alert_id');
    }
    alertStore.deleteAlert(owner, String(req.params.id));
    res.status(204).end();
  }),
);

/* ------------------------------------------------------------------ */
/* Web Push                                                            */
/* ------------------------------------------------------------------ */

api.get('/push/key', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    enabled: config.alerts.pushEnabled,
    publicKey: config.alerts.pushEnabled ? config.alerts.vapidPublicKey : null,
  });
});

api.post(
  '/push/subscribe',
  h(async (req, res) => {
    const owner = device(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const sub = (body.subscription ?? body) as {
      endpoint?: unknown;
      keys?: { p256dh?: unknown; auth?: unknown };
    };
    const endpoint = String(sub.endpoint ?? '');
    const p256dh = String(sub.keys?.p256dh ?? '');
    const auth = String(sub.keys?.auth ?? '');
    if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) {
      throw new ApiError(400, 'Subscription push tidak valid.', 'invalid_subscription');
    }
    alertStore.savePushSub(owner, { endpoint, keys: { p256dh, auth } });
    res.status(201).json({ ok: true });
  }),
);

api.delete(
  '/push/subscribe',
  h(async (req, res) => {
    const owner = device(req);
    const endpoint = String(
      (req.body as { endpoint?: unknown } | undefined)?.endpoint ?? req.query.endpoint ?? '',
    );
    if (!endpoint) throw new ApiError(400, 'Endpoint wajib diisi.', 'invalid_endpoint');
    const owns = alertStore.listPushSubs(owner).some((s) => s.endpoint === endpoint);
    if (owns) alertStore.deletePushSub(endpoint);
    res.status(204).end();
  }),
);

/* ------------------------------------------------------------------ */
/* Cloud sync (anonymous code; no account required)                    */
/* ------------------------------------------------------------------ */

api.post('/sync', (_req, res) => {
  res.status(201).json({ code: alertStore.createSyncCode() });
});

api.get(
  '/sync/:code',
  h(async (req, res) => {
    const code = String(req.params.code ?? '').toUpperCase();
    if (!SYNC_CODE.test(code)) throw new ApiError(400, 'Kode sync tidak valid.', 'invalid_sync_code');
    const snapshot = alertStore.getSync(code);
    if (!snapshot) throw new ApiError(404, 'Kode sync tidak ditemukan.', 'sync_not_found');
    res.set('Cache-Control', 'no-store');
    res.json(snapshot);
  }),
);

api.put(
  '/sync/:code',
  h(async (req, res) => {
    const code = String(req.params.code ?? '').toUpperCase();
    if (!SYNC_CODE.test(code)) throw new ApiError(400, 'Kode sync tidak valid.', 'invalid_sync_code');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!('payload' in body)) throw new ApiError(400, 'Payload wajib diisi.', 'invalid_payload');
    const serialized = JSON.stringify(body.payload ?? null);
    if (Buffer.byteLength(serialized, 'utf8') > 200_000) {
      throw new ApiError(413, 'Payload sync terlalu besar (maks 200 KB).', 'payload_too_large');
    }
    const expected =
      body.version === undefined || body.version === null ? undefined : Number(body.version);
    if (expected !== undefined && !Number.isInteger(expected)) {
      throw new ApiError(400, 'Version harus bilangan bulat.', 'invalid_version');
    }
    const result = alertStore.putSync(code, body.payload ?? null, expected);
    if (!result.ok) {
      if (result.reason === 'not_found') {
        throw new ApiError(404, 'Kode sync tidak ditemukan.', 'sync_not_found');
      }
      res.status(409).json({
        error: 'Data sync sudah berubah di perangkat lain. Muat ulang lalu coba lagi.',
        code: 'sync_conflict',
        snapshot: result.snapshot,
      });
      return;
    }
    res.json(result.snapshot);
  }),
);

/* ------------------------------------------------------------------ */
/* Observability                                                       */
/* ------------------------------------------------------------------ */

api.get('/metrics', (_req, res) => {
  if (!config.metrics.enabled) throw new ApiError(404, 'Metrics tidak aktif.', 'metrics_disabled');
  res.set('Cache-Control', 'no-store');
  res.type('text/plain; version=0.0.4; charset=utf-8').send(renderMetrics());
});

api.post(
  '/client-errors',
  h(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const message = String(body.message ?? '').slice(0, 500);
    if (!message) throw new ApiError(400, 'Pesan error wajib diisi.', 'invalid_error');
    log.warn('client error', {
      message,
      url: String(body.url ?? '').slice(0, 300),
      stack: String(body.stack ?? '').slice(0, 1200),
    });
    incClientError();
    res.status(204).end();
  }),
);

/* ------------------------------------------------------------------ */
/* AI                                                                  */
/* ------------------------------------------------------------------ */

api.get('/ai/status', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(aiStatus());
});

api.post(
  '/ai/analyze',
  aiLimiter,
  h(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = coinId(body.coinId);
    const cur = currency(body.currency);
    const lang = language(body.lang);
    const rawQuestion = body.question;
    if (rawQuestion !== undefined && typeof rawQuestion !== 'string') {
      throw new ApiError(400, 'Pertanyaan harus berupa teks.', 'invalid_question');
    }
    const question = typeof rawQuestion === 'string' ? rawQuestion.trim() : '';
    if (question.length > 600) {
      throw new ApiError(400, 'Pertanyaan maksimal 600 karakter.', 'question_too_long');
    }

    // Fail before spending upstream calls when the feature is not configured.
    if (!aiStatus().enabled) {
      throw new ApiError(
        503,
        'Fitur AI tidak aktif. Set GEMINI_API_KEY untuk mengaktifkan.',
        'ai_disabled',
      );
    }

    const [coin, chart30, chart90, fng, news] = await Promise.all([
      getCoinWithFallback(id),
      getChartWithFallback(id, cur, '30'),
      getChartWithFallback(id, cur, '90'),
      getFearGreed().catch(() => null),
      getNews().catch(() => []),
    ]);

    const result = await analyzeCoin({
      coin: coin.data,
      analytics30: computeAnalytics(chart30.data, '30'),
      analytics90: computeAnalytics(chart90.data, '90'),
      fearGreed: fng ? { value: fng.value, classification: fng.classification } : null,
      news,
      currency: cur,
      question: question || undefined,
      language: lang,
    });

    res.json(result);
  }),
);

api.post(
  '/ai/brief',
  aiLimiter,
  h(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const cur = currency(body.currency);
    const lang = language(body.lang);

    if (!aiStatus().enabled) {
      throw new ApiError(
        503,
        'Fitur AI tidak aktif. Set GEMINI_API_KEY untuk mengaktifkan.',
        'ai_disabled',
      );
    }

    const [global, markets, fng, news] = await Promise.all([
      getGlobalWithFallback(cur),
      getMarkets(cur, 250),
      getFearGreed().catch(() => null),
      getNews().catch(() => []),
    ]);

    const result = await marketBrief({
      global: global.data,
      markets: markets.data,
      fearGreed: fng ? { value: fng.value, classification: fng.classification } : null,
      news,
      currency: cur,
      language: lang,
    });

    res.json(result);
  }),
);
