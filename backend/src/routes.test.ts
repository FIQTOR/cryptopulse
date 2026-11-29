import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

const app = createApp();

describe('API validation', () => {
  it('reports health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, service: 'cryptopulse' });
  });

  it('rejects a non-numeric per_page instead of forwarding NaN upstream', async () => {
    const res = await request(app).get('/api/markets?per_page=abc');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_param');
  });

  it('rejects out-of-range pagination', async () => {
    expect((await request(app).get('/api/markets?per_page=9999')).status).toBe(400);
    expect((await request(app).get('/api/markets?page=0')).status).toBe(400);
  });

  it('rejects unknown currencies and ranges', async () => {
    expect((await request(app).get('/api/markets?currency=gbp')).body.code).toBe('invalid_currency');
    expect((await request(app).get('/api/chart/bitcoin?days=2')).body.code).toBe('invalid_range');
    expect((await request(app).get('/api/chart/bitcoin?type=pie')).body.code).toBe(
      'invalid_chart_type',
    );
  });

  it('rejects malformed coin ids', async () => {
    const res = await request(app).get('/api/coin/..%2Fetc%2Fpasswd');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_coin_id');
  });

  it('rejects oversized AI questions and bad ids before calling upstreams', async () => {
    const res = await request(app)
      .post('/api/ai/analyze')
      .send({ coinId: 'bitcoin', question: 'x'.repeat(601) });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('question_too_long');

    const bad = await request(app).post('/api/ai/analyze').send({ coinId: 'bad id!' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('invalid_coin_id');
  });

  it('exposes AI status in a stable shape', async () => {
    const res = await request(app).get('/api/ai/status');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ model: expect.any(String), language: expect.any(String) });
    expect(typeof res.body.enabled).toBe('boolean');
  });

  it('returns 503 ai_disabled for a valid request when no key is configured', async () => {
    const status = await request(app).get('/api/ai/status');
    if (status.body.enabled) return; // a key is configured in this environment

    const res = await request(app).post('/api/ai/analyze').send({ coinId: 'bitcoin' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_disabled');
  });

  it('returns JSON 404 for unknown endpoints', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
  });

  it('requires a device id for server-side alerts', async () => {
    const missing = await request(app).get('/api/alerts');
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('missing_device_id');

    const ok = await request(app).get('/api/alerts').set('x-device-id', 'test-device-abc123');
    expect(ok.status).toBe(200);
    expect(Array.isArray(ok.body)).toBe(true);
  });

  it('validates compare and sync parameters before touching upstreams', async () => {
    const tooMany = await request(app).get(
      '/api/compare?ids=bitcoin,ethereum,binancecoin,solana,ripple,cardano,dogecoin',
    );
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.code).toBe('too_many_ids');

    const badCode = await request(app).get('/api/sync/nope');
    expect(badCode.status).toBe(400);
    expect(badCode.body.code).toBe('invalid_sync_code');
  });

  it('creates a sync code and round-trips a payload', async () => {
    const created = await request(app).post('/api/sync');
    expect(created.status).toBe(201);
    expect(created.body.code).toMatch(/^[A-Z2-9]{10}$/);

    const code = created.body.code as string;
    const put = await request(app)
      .put(`/api/sync/${code}`)
      .send({ payload: { watchlist: ['bitcoin'] }, version: 0 });
    expect(put.status).toBe(200);
    expect(put.body.version).toBe(1);

    const get = await request(app).get(`/api/sync/${code}`);
    expect(get.status).toBe(200);
    expect(get.body.payload).toEqual({ watchlist: ['bitcoin'] });
  });

  it('exposes metrics and push capability', async () => {
    const metrics = await request(app).get('/api/metrics');
    expect(metrics.status).toBe(200);
    expect(metrics.text).toContain('cryptopulse_up 1');

    const key = await request(app).get('/api/push/key');
    expect(key.status).toBe(200);
    expect(typeof key.body.enabled).toBe('boolean');

    const channels = await request(app).get('/api/alerts/channels');
    expect(channels.status).toBe(200);
    expect(typeof channels.body.checkMs).toBe('number');
  });
});
