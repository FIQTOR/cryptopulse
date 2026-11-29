import { describe, it, expect } from 'vitest';
import { decodeEntities, detectCoins, scoreSentiment } from './services/news.js';

describe('news decodeEntities', () => {
  it('decodes apostrophes (numeric and named)', () => {
    expect(decodeEntities('Google&#39;s new model')).toBe("Google's new model");
    expect(decodeEntities('Khaled &apos;Team')).toBe("Khaled 'Team");
  });

  it('decodes ampersands, angles and quotes', () => {
    expect(decodeEntities('A &amp; B')).toBe('A & B');
    expect(decodeEntities('&quot;hi&quot;')).toBe('"hi"');
    expect(decodeEntities('&lt;tag&gt;')).toBe('<tag>');
    expect(decodeEntities('a&nbsp;b')).toBe('a b');
  });

  it('decodes hex entities', () => {
    expect(decodeEntities('it&#x27;s')).toBe("it's");
  });

  it('does not double-decode ampersands', () => {
    // &amp;lt; should become &lt;, not <
    expect(decodeEntities('&amp;lt;')).toBe('&lt;');
  });
});

describe('news sentiment', () => {
  it('labels clearly positive and negative headlines', () => {
    expect(scoreSentiment('Bitcoin surges to a record high on ETF inflows').label).toBe(
      'bullish',
    );
    expect(scoreSentiment('Exchange hacked: users lose funds in a scam').label).toBe(
      'bearish',
    );
    expect(scoreSentiment('Bitcoin trading update for the week').label).toBe('neutral');
  });

  it('returns a bounded score', () => {
    const s = scoreSentiment('rally rally rally crash');
    expect(s.score).toBeGreaterThan(0);
    expect(s.score).toBeLessThanOrEqual(1);
    expect(s.positive).toBe(3);
    expect(s.negative).toBe(1);
  });

  it('detects full names and standalone tickers without short-symbol noise', () => {
    const coins = [
      { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' },
      { id: 'ethereum', name: 'Ethereum', symbol: 'ETH' },
      { id: 'artificial-superintelligence-alliance', name: 'AI', symbol: 'AI' },
    ];
    expect(detectCoins('Bitcoin and ETH rally while AI tokens lag', coins)).toEqual([
      'bitcoin',
      'ethereum',
    ]);
  });
});
