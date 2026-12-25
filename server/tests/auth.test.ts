import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import type { AuthOptions } from '../src/auth/routes.js';
import { FakeAuthRepository } from './helpers/fake-auth-repository.js';

const TEST_HOST = 'localhost:3000';
const TEST_ORIGIN = 'http://localhost:3000';

const CREDENTIALS = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  password: 'correct horse battery',
};

function setup(auth: Partial<AuthOptions> = {}, allowedOrigins: string[] = []) {
  const repository = new FakeAuthRepository();
  const app = createApp({
    db: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    logErrors: false,
    allowedOrigins,
    auth: { repository, ...auth },
  });
  return { app, repository };
}

function post(app: ReturnType<typeof createApp>, path: string) {
  return request(app).post(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
}

function setCookies(response: { headers: Record<string, unknown> }): string[] {
  const header = response.headers['set-cookie'] as unknown;
  if (!header) return [];
  return Array.isArray(header) ? (header as string[]) : [header as string];
}

function sessionCookie(response: { headers: Record<string, unknown> }): string {
  const cookie = setCookies(response).find((item) => item.startsWith('settled_session='));
  expect(cookie).toBeDefined();
  return (cookie as string).split(';')[0] as string;
}

describe('POST /api/auth/signup', () => {
  it('creates an account, hashes the password with Argon2id, and sets a safe cookie', async () => {
    const { app, repository } = setup();

    const response = await post(app, '/api/auth/signup').send({
      ...CREDENTIALS,
      email: 'Asha@Example.com',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      user: {
        id: expect.any(String),
        email: 'asha@example.com',
        name: 'Asha Rao',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('password');

    const stored = repository.storedUser('asha@example.com');
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.passwordHash).not.toContain(CREDENTIALS.password);

    const cookie = setCookies(response).find((item) => item.startsWith('settled_session='));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/Max-Age=2592000/);
  });

  it('marks the cookie Secure in production', async () => {
    const { app } = setup({ cookieSecure: true });

    const response = await post(app, '/api/auth/signup').send(CREDENTIALS);

    expect(response.status).toBe(201);
    const cookie = setCookies(response).find((item) => item.startsWith('settled_session='));
    expect(cookie).toMatch(/;\s*Secure/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects a duplicate email, even with different capital letters', async () => {
    const { app, repository } = setup();

    const first = await post(app, '/api/auth/signup').send(CREDENTIALS);
    const second = await post(app, '/api/auth/signup').send({
      ...CREDENTIALS,
      email: 'ASHA@example.COM',
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      error: {
        code: 'email_taken',
        message: 'An account with this email already exists. Sign in instead.',
        fields: { email: 'This email is already registered.' },
      },
    });
    expect(setCookies(second)).toEqual([]);
    expect(repository.countUsers()).toBe(1);
  });

  it('returns field errors for invalid input and creates no account', async () => {
    const { app, repository } = setup();

    const response = await post(app, '/api/auth/signup').send({
      name: '   ',
      email: 'not-an-email',
      password: 'short',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
    expect(Object.keys(response.body.error.fields).sort()).toEqual([
      'email',
      'name',
      'password',
    ]);
    expect(setCookies(response)).toEqual([]);
    expect(repository.countUsers()).toBe(0);
  });
});

describe('POST /api/auth/login', () => {
  it('signs in with the correct password and sets a session cookie', async () => {
    const { app } = setup();
    await post(app, '/api/auth/signup').send(CREDENTIALS);

    const response = await post(app, '/api/auth/login').send({
      email: CREDENTIALS.email,
      password: CREDENTIALS.password,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: { id: expect.any(String), email: CREDENTIALS.email, name: CREDENTIALS.name },
    });
    const cookie = setCookies(response).find((item) => item.startsWith('settled_session='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects a wrong password with a generic error and no session', async () => {
    const { app, repository } = setup();
    await post(app, '/api/auth/signup').send(CREDENTIALS);

    const response = await post(app, '/api/auth/login').send({
      email: CREDENTIALS.email,
      password: 'wrong password',
    });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: 'invalid_credentials',
        message: 'Email or password is not correct.',
      },
    });
    expect(setCookies(response)).toEqual([]);
    expect(repository.countSessions()).toBe(1); // only the session from sign-up
  });

  it('gives the same error for an unknown email', async () => {
    const { app } = setup();

    const response = await post(app, '/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'some password',
    });

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: 'invalid_credentials',
        message: 'Email or password is not correct.',
      },
    });
    expect(setCookies(response)).toEqual([]);
  });

  it('returns field errors for malformed login input', async () => {
    const { app } = setup();

    const response = await post(app, '/api/auth/login').send({
      email: 'not-an-email',
      password: '',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
    expect(Object.keys(response.body.error.fields).sort()).toEqual(['email', 'password']);
  });
});

describe('Session routes', () => {
  it('GET /api/auth/me returns the signed-in user', async () => {
    const { app } = setup();
    const signup = await post(app, '/api/auth/signup').send(CREDENTIALS);
    const cookie = sessionCookie(signup);

    const response = await request(app).get('/api/auth/me').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: signup.body.user.id,
        email: CREDENTIALS.email,
        name: CREDENTIALS.name,
      },
    });
  });

  it('GET /api/auth/me returns 401 without a valid session', async () => {
    const { app } = setup();

    const missing = await request(app).get('/api/auth/me');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('unauthenticated');

    const bogus = await request(app)
      .get('/api/auth/me')
      .set('Cookie', 'settled_session=not-a-real-token');
    expect(bogus.status).toBe(401);
    expect(bogus.body.error.code).toBe('unauthenticated');
  });

  it('POST /api/auth/logout clears the cookie and ends the session', async () => {
    const { app, repository } = setup();
    const signup = await post(app, '/api/auth/signup').send(CREDENTIALS);
    const cookie = sessionCookie(signup);

    const logout = await post(app, '/api/auth/logout').set('Cookie', cookie);

    expect(logout.status).toBe(204);
    const cleared = setCookies(logout).find((item) => item.startsWith('settled_session='));
    expect(cleared).toMatch(/settled_session=;/);
    expect(cleared).toMatch(/HttpOnly/i);
    expect(cleared).toMatch(/SameSite=Lax/i);
    expect(repository.countSessions()).toBe(0);

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(401);
  });

  it('POST /api/auth/logout without a session still returns 204', async () => {
    const { app } = setup();
    const response = await post(app, '/api/auth/logout');
    expect(response.status).toBe(204);
  });
});

describe('Origin check', () => {
  it('rejects a sign-up from a different origin and creates no account', async () => {
    const { app, repository } = setup();

    const response = await request(app)
      .post('/api/auth/signup')
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .send(CREDENTIALS);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: {
        code: 'invalid_origin',
        message: 'This request must come from the Settled app.',
      },
    });
    expect(setCookies(response)).toEqual([]);
    expect(repository.countUsers()).toBe(0);
  });

  it('rejects a sign-up with no Origin header', async () => {
    const { app, repository } = setup();

    const response = await request(app)
      .post('/api/auth/signup')
      .set('Host', TEST_HOST)
      .send(CREDENTIALS);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('invalid_origin');
    expect(repository.countUsers()).toBe(0);
  });

  it('rejects an Origin with a different port', async () => {
    const { app } = setup();

    const response = await request(app)
      .post('/api/auth/login')
      .set('Host', TEST_HOST)
      .set('Origin', 'http://localhost:4000')
      .send({ email: CREDENTIALS.email, password: CREDENTIALS.password });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('invalid_origin');
  });

  it('allows a configured public origin when a proxy changes the Host header', async () => {
    const { app, repository } = setup({}, ['https://app.example.com']);

    const response = await request(app)
      .post('/api/auth/signup')
      .set('Host', 'internal-api:3001')
      .set('Origin', 'https://app.example.com')
      .send(CREDENTIALS);

    expect(response.status).toBe(201);
    expect(repository.countUsers()).toBe(1);

    const other = await request(app)
      .post('/api/auth/signup')
      .set('Host', 'internal-api:3001')
      .set('Origin', 'https://app.example.com.evil.test')
      .send({ ...CREDENTIALS, email: 'other@example.com' });

    expect(other.status).toBe(403);
    expect(repository.countUsers()).toBe(1);
  });

  it('rejects a cross-origin logout and keeps the session active', async () => {
    const { app, repository } = setup();
    const signup = await post(app, '/api/auth/signup').send(CREDENTIALS);
    const cookie = sessionCookie(signup);

    const logout = await request(app)
      .post('/api/auth/logout')
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie);

    expect(logout.status).toBe(403);
    expect(logout.body.error.code).toBe('invalid_origin');
    expect(repository.countSessions()).toBe(1);

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
  });
});

describe('Rate limiting', () => {
  it('limits sign-up attempts per IP', async () => {
    const { app, repository } = setup({
      rateLimits: { signup: { windowMs: 60_000, limit: 2 } },
    });

    const first = await post(app, '/api/auth/signup').send({
      ...CREDENTIALS,
      email: 'one@example.com',
    });
    const second = await post(app, '/api/auth/signup').send({
      ...CREDENTIALS,
      email: 'two@example.com',
    });
    const third = await post(app, '/api/auth/signup').send({
      ...CREDENTIALS,
      email: 'three@example.com',
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('rate_limited');
    expect(setCookies(third)).toEqual([]);
    expect(repository.countUsers()).toBe(2);
  });

  it('limits login attempts per IP, even with the correct password', async () => {
    const { app, repository } = setup({
      rateLimits: { login: { windowMs: 60_000, limit: 2 } },
    });
    await post(app, '/api/auth/signup').send(CREDENTIALS);

    const attempt = () =>
      post(app, '/api/auth/login').send({
        email: CREDENTIALS.email,
        password: CREDENTIALS.password,
      });

    const first = await attempt();
    const second = await attempt();
    const third = await attempt();

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('rate_limited');
    expect(setCookies(third)).toEqual([]);
    expect(repository.countSessions()).toBe(3); // sign-up plus two logins
  });
});
