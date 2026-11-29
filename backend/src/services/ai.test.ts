import { afterEach, describe, expect, it, vi } from 'vitest';
import { callGemini } from './ai.js';

const opts = {
  apiKey: 'test-key',
  model: 'gemini-3.8-flash',
  fallbackModel: 'gemini-2.5-flash',
  baseUrl: 'https://generativelanguage.example.test/v1beta',
  timeoutMs: 1000,
  maxOutputTokens: 200,
  language: 'id' as const,
};

function geminiOk(text: string, status = 200) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('callGemini', () => {
  it('joins response parts and reports the model used', async () => {
    const fetchMock = vi.fn(async () => geminiOk('Halo'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await callGemini('analisa', opts);

    expect(result).toEqual({ text: 'Halo', model: 'gemini-3.8-flash' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-3.8-flash:generateContent');
    expect(url).toContain('key=test-key');
    expect(init.method).toBe('POST');
  });

  it('falls back to the secondary model when the configured one is unknown', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 404 }))
      .mockResolvedValueOnce(geminiOk('fallback answer'));
    vi.stubGlobal('fetch', fetchMock);

    const result = await callGemini('analisa', opts);

    expect(result.model).toBe('gemini-2.5-flash');
    expect(result.text).toBe('fallback answer');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps quota errors to a 429 ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));

    await expect(callGemini('x', opts)).rejects.toMatchObject({
      status: 429,
      code: 'ai_rate_limited',
    });
  });

  it('maps auth/config errors to a 503 without leaking the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })));

    await expect(callGemini('x', opts)).rejects.toMatchObject({
      status: 503,
      code: 'ai_auth_failed',
    });
  });

  it('rejects blocked prompts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), {
            status: 200,
          }),
      ),
    );

    await expect(callGemini('x', opts)).rejects.toMatchObject({ status: 422, code: 'ai_blocked' });
  });

  it('rejects empty candidate responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 })),
    );

    await expect(callGemini('x', opts)).rejects.toMatchObject({ status: 502, code: 'ai_empty' });
  });
});
