import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type Database } from '../src/app.js';

function makeDb(query: Database['query']): Database {
  return { query };
}

describe('GET /api/health', () => {
  it('returns 200 when the database answers', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] });
    const app = createApp({ db: makeDb(query), logErrors: false });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', database: 'ok' });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('returns 503 without leaking details when the database is unavailable', async () => {
    const query = vi.fn().mockRejectedValue(new Error('connection refused'));
    const app = createApp({ db: makeDb(query), logErrors: false });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'error', database: 'unavailable' });
  });
});

describe('API fallbacks', () => {
  it('returns a JSON 404 for unknown API routes', async () => {
    const app = createApp({ db: makeDb(vi.fn()), logErrors: false });

    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'not_found', message: 'API route not found.' },
    });
  });

  it('returns a JSON 400 for malformed JSON bodies', async () => {
    const app = createApp({ db: makeDb(vi.fn()), logErrors: false });

    const response = await request(app)
      .post('/api/anything')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'invalid_json', message: 'Request body must be valid JSON.' },
    });
  });
});
