import { cached, TTL } from '../cache.js';
import { fetchText } from '../http.js';
import type { NewsItem, NewsSentiment } from '../types.js';

/**
 * Crypto news via free RSS feeds — no API key required.
 * Feeds are parsed with a tiny dependency-free XML extractor.
 *
 * Sentiment is an offline lexicon (not an LLM call): cheap, deterministic and
 * available even when AI is disabled. It is directional context, not advice.
 */
export type { NewsItem };

const FEEDS: Array<{ source: string; url: string }> = [
  { source: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { source: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { source: 'Decrypt', url: 'https://decrypt.co/feed' },
];

const POSITIVE = [
  'surge', 'soar', 'rally', 'gain', 'gains', 'bull', 'bullish', 'adoption', 'approval',
  'approved', 'upgrade', 'record', 'high', 'inflow', 'inflows', 'partnership', 'launch',
  'buy', 'buys', 'accumulate', 'accumulation', 'support', 'breakout', 'profit', 'growth',
  'positive', 'rebound', 'recovery', 'etf', 'institutional', 'integration', 'wins',
  'naik', 'melonjak', 'menguat', 'positif', 'untung', 'dukungan', 'adopsi', 'rekor',
  'tumbuh', 'penguatan', 'kenaikan', 'laba',
];

const NEGATIVE = [
  'crash', 'plunge', 'drop', 'drops', 'fall', 'falls', 'bear', 'bearish', 'hack', 'hacked',
  'exploit', 'exploited', 'lawsuit', 'sues', 'sued', 'ban', 'banned', 'outflow', 'outflows',
  'liquidation', 'liquidations', 'fraud', 'scam', 'delisting', 'delist', 'sell-off',
  'decline', 'loss', 'losses', 'fear', 'warning', 'probe', 'investigation', 'bankruptcy',
  'collapse', 'plummet', 'dump', 'risk', 'risks',
  'turun', 'anjlok', 'melemah', 'negatif', 'rugi', 'likuidasi', 'penipuan', 'larangan',
  'gugatan', 'penurunan', 'kerugian', 'bangkrut', 'ambruk', 'risiko',
];

function countWords(text: string, words: string[]): number {
  let total = 0;
  for (const w of words) {
    const matches = text.match(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'));
    total += matches?.length ?? 0;
  }
  return total;
}

/** -1 … +1 lexicon score. Exported for tests. */
export function scoreSentiment(text: string): NewsSentiment {
  const normalized = text.toLowerCase();
  const positive = countWords(normalized, POSITIVE);
  const negative = countWords(normalized, NEGATIVE);
  const total = positive + negative;
  const score = total === 0 ? 0 : (positive - negative) / total;
  const rounded = Math.round(score * 100) / 100;
  return {
    score: rounded,
    label: rounded > 0.15 ? 'bullish' : rounded < -0.15 ? 'bearish' : 'neutral',
    positive,
    negative,
  };
}

/**
 * Find coin ids mentioned in a piece of text. Names are matched
 * case-insensitively; tickers only as standalone uppercase words (and only
 * 3+ chars) so short symbols like "AI" do not create noise.
 */
export function detectCoins(
  text: string,
  coins: Array<{ id: string; name: string; symbol: string }>,
  limit = 5,
): string[] {
  const found: string[] = [];
  for (const coin of coins) {
    if (found.length >= limit) break;
    const name = coin.name.trim();
    if (name.length >= 3) {
      const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(text)) {
        found.push(coin.id);
        continue;
      }
    }
    const symbol = coin.symbol.trim().toUpperCase();
    if (symbol.length >= 3) {
      const re = new RegExp(`\\b${symbol}\\b`);
      if (re.test(text)) found.push(coin.id);
    }
  }
  return [...new Set(found)];
}

/** Decode the handful of HTML entities that show up in RSS text. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    // &amp; must be decoded last so `&amp;lt;` becomes `&lt;`, not `<`.
    .replace(/&amp;/g, '&');
}

function extract(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  if (!m) return '';
  const text = m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
  return decodeEntities(text);
}

function extractAll(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out.push(m[1]);
  return out;
}

async function fetchFeed(source: string, url: string): Promise<NewsItem[]> {
  const xml = await fetchText(url, {
    accept: 'application/rss+xml, application/xml, text/xml, */*',
  });
  const items = extractAll(xml, 'item');
  return items
    .map((item, i): NewsItem | null => {
      const title = extract(item, 'title');
      const link = extract(item, 'link');
      if (!title || !link) return null;
      const pubDate = extract(item, 'pubDate') || extract(item, 'dc:date');
      const desc = extract(item, 'description');
      const mediaMatch =
        item.match(/<media:content[^>]*url="([^"]+)"/i) || item.match(/<enclosure[^>]*url="([^"]+)"/i);
      const parsed = pubDate ? new Date(pubDate).getTime() : Date.now();
      return {
        id: `${source}-${i}-${link}`,
        title,
        url: link,
        source,
        imageUrl: mediaMatch ? mediaMatch[1] : null,
        publishedAt: Number.isFinite(parsed) ? parsed : Date.now(),
        body: desc,
        sentiment: scoreSentiment(`${title}. ${desc}`),
      } satisfies NewsItem;
    })
    .filter((n): n is NewsItem => n !== null)
    .slice(0, 15);
}

export async function getNews(): Promise<NewsItem[]> {
  return cached('news', TTL.news, async () => {
    const results = await Promise.allSettled(FEEDS.map((f) => fetchFeed(f.source, f.url)));
    const items = results
      .filter((r): r is PromiseFulfilledResult<NewsItem[]> => r.status === 'fulfilled')
      .flatMap((r) => r.value);
    items.sort((a, b) => b.publishedAt - a.publishedAt);
    return items.slice(0, 40);
  });
}
