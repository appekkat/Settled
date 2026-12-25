import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { TrustProxySetting } from '../src/config.js';
import { FakeAuthRepository } from './helpers/fake-auth-repository.js';

const TEST_HOST = 'localhost:3000';
const TEST_ORIGIN = 'http://localhost:3000';
const CREDENTIALS = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  password: 'correct horse battery',
};

function setup(trustProxy: TrustProxySetting) {
  const repository = new FakeAuthRepository();
  const app = createApp({
    db: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    logErrors: false,
    trustProxy,
    auth: {
      repository,
      rateLimits: { login: { windowMs: 60_000, limit: 1 } },
    },
  });
  return { app, repository };
}

async function signUp(app: ReturnType<typeof createApp>) {
  const response = await request(app)
    .post('/api/auth/signup')
    .set('Host', TEST_HOST)
    .set('Origin', TEST_ORIGIN)
    .send(CREDENTIALS);
  expect(response.status).toBe(201);
}

function attemptWithForwardedFor(app: ReturnType<typeof createApp>, forwardedFor: string) {
  return request(app)
    .post('/api/auth/login')
    .set('Host', TEST_HOST)
    .set('Origin', TEST_ORIGIN)
    .set('X-Forwarded-For', forwardedFor)
    .send({ email: CREDENTIALS.email, password: 'wrong password' });
}

describe('trust proxy for rate limiting', () => {
  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    const { app } = setup(false);
    await signUp(app);

    // A client tries to change its IP with each request. The header is ignored,
    // so all attempts share the same bucket and the second one is blocked.
    const first = await attemptWithForwardedFor(app, '203.0.113.10');
    const second = await attemptWithForwardedFor(app, '203.0.113.20');

    expect(first.status).toBe(401);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('rate_limited');
  });

  it('reads the client IP added by the trusted loopback proxy', async () => {
    const { app } = setup(['loopback']);
    await signUp(app);

    const clientA = await attemptWithForwardedFor(app, '203.0.113.10');
    const clientB = await attemptWithForwardedFor(app, '203.0.113.20');
    // A fake entry on the left must not change the IP added by the proxy.
    const clientAWithFakeLeft = await attemptWithForwardedFor(
      app,
      '198.51.100.77, 203.0.113.10',
    );
    const clientBAgain = await attemptWithForwardedFor(app, '203.0.113.20');

    expect(clientA.status).toBe(401);
    expect(clientB.status).toBe(401);
    expect(clientAWithFakeLeft.status).toBe(429);
    expect(clientBAgain.status).toBe(429);
  });

  it('trusts only the configured proxy addresses', async () => {
    // The test request comes from 127.0.0.1, which is not in this list.
    const { app } = setup(['10.0.0.1']);
    await signUp(app);

    const first = await attemptWithForwardedFor(app, '203.0.113.10');
    const second = await attemptWithForwardedFor(app, '203.0.113.20');

    expect(first.status).toBe(401);
    expect(second.status).toBe(429);
  });

  it('accepts a hop count for a single private proxy', async () => {
    const { app } = setup(1);
    await signUp(app);

    const clientA = await attemptWithForwardedFor(app, '203.0.113.10');
    const clientB = await attemptWithForwardedFor(app, '203.0.113.20');
    const clientAAgain = await attemptWithForwardedFor(app, '203.0.113.10');

    expect(clientA.status).toBe(401);
    expect(clientB.status).toBe(401);
    expect(clientAAgain.status).toBe(429);
  });
});
