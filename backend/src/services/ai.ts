import { aiDisabledReason, config } from '../config.js';
import { cached, TTL } from '../cache.js';
import { ApiError } from '../http.js';
import { log } from '../log.js';
import type * as cg from './coingecko.js';
import type { Analytics, Currency, GlobalData, MarketCoin, NewsItem } from '../types.js';

/**
 * Optional AI layer (Google Gemini, REST — no SDK dependency).
 *
 * Enabled only when GEMINI_API_KEY is set and AI_ENABLED is not false.
 * The model is configurable (GEMINI_MODEL, default gemini-3.8-flash) and we
 * fall back to GEMINI_FALLBACK_MODEL when the configured model is unavailable.
 */

export type AiLanguage = 'id' | 'en';

export interface AiStatus {
  enabled: boolean;
  model: string;
  reason: string | null;
  language: AiLanguage;
}

export interface AiResult {
  text: string;
  model: string;
  generatedAt: number;
}

export function aiStatus(): AiStatus {
  return {
    enabled: config.ai.enabled,
    model: config.ai.model,
    reason: aiDisabledReason(),
    language: config.ai.defaultLanguage,
  };
}

interface GeminiPayload {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

interface GeminiOptions {
  apiKey: string;
  model: string;
  fallbackModel: string;
  baseUrl: string;
  timeoutMs: number;
  maxOutputTokens: number;
  language: AiLanguage;
}

const SYSTEM_ID = [
  'Kamu adalah CryptoPulse Analytics, analis data pasar kripto.',
  'Tugasmu menjelaskan data yang diberikan secara ringkas, netral, dan mudah dipahami.',
  'Aturan wajib:',
  '- Hanya analisis data, BUKAN saran jual/beli dan BUKAN prediksi harga.',
  '- Jangan mengarang angka. Gunakan hanya angka dari konteks.',
  '- Sebutkan ketidakpastian dan risiko dengan jelas.',
  '- Format: 4 bagian pendek berjudul "Ringkasan", "Data kunci", "Risiko", "Yang perlu dipantau".',
  '- Maksimal 220 kata, gunakan bullet pendek.',
].join('\n');

const SYSTEM_EN = [
  'You are CryptoPulse Analytics, a crypto market data analyst.',
  'Explain the provided data briefly, neutrally and clearly.',
  'Hard rules:',
  '- Analytics only: NO buy/sell advice and NO price predictions.',
  '- Never invent numbers. Use only figures from the context.',
  '- Call out uncertainty and risk explicitly.',
  '- Format: four short sections titled "Summary", "Key data", "Risks", "What to watch".',
  '- Max 220 words, short bullets.',
].join('\n');

function systemPrompt(language: AiLanguage): string {
  return language === 'en' ? SYSTEM_EN : SYSTEM_ID;
}

const fmt = (n: number | null | undefined, digits = 2): string =>
  n === null || n === undefined || !Number.isFinite(n)
    ? 'n/a'
    : n.toLocaleString('en-US', { maximumFractionDigits: digits });

function pct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

/** Small stable hash so repeated identical questions hit the cache. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i);
  return (h >>> 0).toString(36);
}

export async function callGemini(prompt: string, opts: GeminiOptions): Promise<{ text: string; model: string }> {
  const models = [opts.model, opts.fallbackModel].filter(
    (m, i, arr) => Boolean(m) && arr.indexOf(m) === i,
  );
  let lastError: unknown;

  for (const model of models) {
    try {
      return { text: await requestModel(model, prompt, opts), model };
    } catch (err) {
      lastError = err;
      // Only retry with the fallback when the model itself is unknown/retired.
      if (!(err instanceof ApiError) || err.status !== 404) throw err;
      log.warn('gemini model unavailable, trying fallback', { model });
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ApiError(502, 'AI request failed', 'ai_failed');
}

async function requestModel(model: string, prompt: string, opts: GeminiOptions): Promise<string> {
  const url = `${opts.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(opts.apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(opts.language) }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.35,
          topP: 0.9,
          maxOutputTokens: opts.maxOutputTokens,
        },
      }),
      signal: controller.signal,
    });

    const raw = await res.text();
    let body: GeminiPayload = {};
    try {
      body = raw ? (JSON.parse(raw) as GeminiPayload) : {};
    } catch {
      body = {};
    }

    const modelMissing =
      res.status === 404 ||
      (res.status === 400 && /not found|not supported|invalid model/i.test(body.error?.message ?? ''));
    if (modelMissing) {
      throw new ApiError(404, `Model ${model} tidak tersedia`, 'ai_model_not_found');
    }
    if (res.status === 429) {
      throw new ApiError(429, 'Kuota AI tercapai. Coba lagi beberapa saat.', 'ai_rate_limited');
    }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      log.warn('gemini auth/config error', { status: res.status, detail: body.error?.status });
      throw new ApiError(
        503,
        'Konfigurasi AI tidak valid. Periksa GEMINI_API_KEY di .env.',
        'ai_auth_failed',
      );
    }
    if (!res.ok) {
      throw new ApiError(502, `AI upstream error ${res.status}`, 'ai_upstream_error');
    }
    if (body.promptFeedback?.blockReason) {
      throw new ApiError(422, 'Permintaan diblokir oleh filter keamanan AI.', 'ai_blocked');
    }

    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('')
      .trim();

    if (!text) throw new ApiError(502, 'AI tidak mengembalikan jawaban.', 'ai_empty');
    return text;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === 'AbortError') {
      throw new ApiError(504, 'AI timeout. Coba lagi.', 'ai_timeout');
    }
    throw new ApiError(502, `Gagal menghubungi AI: ${(err as Error).message}`, 'ai_unreachable');
  } finally {
    clearTimeout(timer);
  }
}

export interface CoinAnalysisInput {
  coin: cg.CoinDetail;
  analytics30: Analytics;
  analytics90: Analytics;
  fearGreed: { value: number; classification: string } | null;
  news: NewsItem[];
  currency: Currency;
  question?: string;
  language: AiLanguage;
}

export async function analyzeCoin(input: CoinAnalysisInput): Promise<AiResult> {
  if (!config.ai.enabled) {
    throw new ApiError(503, 'Fitur AI tidak aktif. Set GEMINI_API_KEY untuk mengaktifkan.', 'ai_disabled');
  }

  const prompt = coinPrompt(input);
  const key = `ai:coin:${input.coin.id}:${input.currency}:${input.language}:${hash(
    input.question ?? '',
  )}:${config.ai.model}`;

  return cached(key, TTL.ai, async () => {
    const { text, model } = await callGemini(prompt, {
      apiKey: config.ai.apiKey,
      model: config.ai.model,
      fallbackModel: config.ai.fallbackModel,
      baseUrl: config.ai.baseUrl,
      timeoutMs: config.ai.timeoutMs,
      maxOutputTokens: config.ai.maxOutputTokens,
      language: input.language,
    });
    return { text, model, generatedAt: Date.now() } satisfies AiResult;
  });
}

function coinPrompt({ coin, analytics30, analytics90, fearGreed, news, currency, question, language }: CoinAnalysisInput): string {
  const md = coin.market_data;
  const cur = currency;
  const lines = [
    `Koin: ${coin.name} (${coin.symbol.toUpperCase()}) — id ${coin.id}`,
    `Mata uang analisis: ${currency.toUpperCase()}`,
    `Harga: ${fmt(md.current_price[cur])}`,
    `Perubahan 24j: ${pct(md.price_change_percentage_24h)} | 7h: ${pct(md.price_change_percentage_7d)} | 30h: ${pct(md.price_change_percentage_30d)}`,
    `Market cap: ${fmt(md.market_cap[cur], 0)} | Volume 24j: ${fmt(md.total_volume[cur], 0)}`,
    `High/Low 24j: ${fmt(md.high_24h[cur])} / ${fmt(md.low_24h[cur])}`,
    `ATH: ${fmt(md.ath[cur])}`,
    `Supply beredar: ${fmt(md.circulating_supply, 0)} | Max supply: ${md.max_supply ? fmt(md.max_supply, 0) : 'tidak terbatas'}`,
    '',
    'Metrik 30 hari:',
    `- Return ${pct(analytics30.changePct)}, volatilitas tahunan ${fmt(analytics30.volatilityPct)}%, max drawdown ${pct(analytics30.maxDrawdownPct)}`,
    `- Sharpe ${fmt(analytics30.sharpe)}, jarak dari puncak ${pct(analytics30.fromHighPct)}`,
    `- Hari terbaik ${pct(analytics30.bestDayPct)}, terburuk ${pct(analytics30.worstDayPct)}, tren volume ${pct(analytics30.volumeChangePct)}`,
    '',
    'Metrik 90 hari:',
    `- Return ${pct(analytics90.changePct)}, volatilitas tahunan ${fmt(analytics90.volatilityPct)}%, max drawdown ${pct(analytics90.maxDrawdownPct)}`,
    `- Sharpe ${fmt(analytics90.sharpe)}, jarak dari puncak ${pct(analytics90.fromHighPct)}`,
    '',
    fearGreed
      ? `Fear & Greed: ${fearGreed.value}/100 (${fearGreed.classification})`
      : 'Fear & Greed: tidak tersedia',
    '',
    'Judul berita terbaru (konteks sentimen, bukan fakta terverifikasi):',
    ...news.slice(0, 8).map((n) => `- [${n.source}] ${n.title}`),
    '',
    question
      ? `Pertanyaan pengguna: ${question}`
      : 'Berikan analisis data koin ini untuk membantu pengguna memahami kondisi pasar.',
  ];

  if (language === 'en') {
    return `Respond in English.\n\n${lines.join('\n')}`;
  }
  return `Jawab dalam Bahasa Indonesia.\n\n${lines.join('\n')}`;
}

export interface MarketBriefInput {
  global: GlobalData;
  markets: MarketCoin[];
  fearGreed: { value: number; classification: string } | null;
  news: NewsItem[];
  currency: Currency;
  language: AiLanguage;
}

export async function marketBrief(input: MarketBriefInput): Promise<AiResult> {
  if (!config.ai.enabled) {
    throw new ApiError(503, 'Fitur AI tidak aktif. Set GEMINI_API_KEY untuk mengaktifkan.', 'ai_disabled');
  }

  const prompt = briefPrompt(input);
  const key = `ai:brief:${input.currency}:${input.language}:${new Date().toISOString().slice(0, 13)}:${config.ai.model}`;

  return cached(key, Math.min(TTL.ai, 3600), async () => {
    const { text, model } = await callGemini(prompt, {
      apiKey: config.ai.apiKey,
      model: config.ai.model,
      fallbackModel: config.ai.fallbackModel,
      baseUrl: config.ai.baseUrl,
      timeoutMs: config.ai.timeoutMs,
      maxOutputTokens: config.ai.maxOutputTokens,
      language: input.language,
    });
    return { text, model, generatedAt: Date.now() } satisfies AiResult;
  });
}

function briefPrompt({ global, markets, fearGreed, news, currency, language }: MarketBriefInput): string {
  const movers = markets
    .filter((c) => c.price_change_percentage_24h !== null)
    .sort(
      (a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0),
    );
  const gainers = movers.slice(0, 5);
  const losers = movers.slice(-5).reverse();
  const up = movers.filter((c) => (c.price_change_percentage_24h ?? 0) > 0).length;

  const lines = [
    `Mata uang: ${currency.toUpperCase()}`,
    `Total market cap: ${fmt(global.totalMarketCap, 0)} (${pct(global.marketCapChange24h)} 24j)`,
    `Volume 24j: ${fmt(global.totalVolume, 0)}`,
    `Dominasi BTC ${fmt(global.btcDominance)}% | ETH ${fmt(global.ethDominance)}%`,
    `Jumlah aset terpantau: ${global.activeCryptocurrencies}`,
    `Breadth: ${up} dari ${movers.length} koin naik dalam 24 jam`,
    fearGreed
      ? `Fear & Greed: ${fearGreed.value}/100 (${fearGreed.classification})`
      : 'Fear & Greed: tidak tersedia',
    '',
    'Top gainers 24j:',
    ...gainers.map((c) => `- ${c.name} (${c.symbol.toUpperCase()}): ${pct(c.price_change_percentage_24h)}`),
    '',
    'Top losers 24j:',
    ...losers.map((c) => `- ${c.name} (${c.symbol.toUpperCase()}): ${pct(c.price_change_percentage_24h)}`),
    '',
    'Berita terbaru:',
    ...news.slice(0, 8).map((n) => `- [${n.source}] ${n.title}`),
    '',
    'Buat ringkasan kondisi pasar hari ini untuk seorang analis.',
  ];

  return `${language === 'en' ? 'Respond in English.' : 'Jawab dalam Bahasa Indonesia.'}\n\n${lines.join('\n')}`;
}
