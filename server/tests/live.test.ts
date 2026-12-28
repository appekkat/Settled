import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { hashSessionToken } from '../src/auth/sessions.js';
import { LiveHub } from '../src/live/hub.js';
import { FakeAuthRepository } from './helpers/fake-auth-repository.js';
import { FakeExpensesRepository } from './helpers/fake-expenses-repository.js';
import { FakeGroupsRepository } from './helpers/fake-groups-repository.js';

const TEST_HOST = 'localhost:3000';
const TEST_ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct horse battery';

interface SignedUpUser {
  id: string;
  name: string;
  email: string;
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

interface StreamBlock {
  event: string;
  data: string;
}

function parseBlock(raw: string): StreamBlock {
  let event = '';
  let heartbeat = false;
  const data: string[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith(':')) {
      heartbeat = true;
      continue;
    }
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  return { event: event || (heartbeat ? 'heartbeat' : 'message'), data: data.join('\n') };
}

interface OpenStream {
  status: number;
  json: unknown;
  next(timeoutMs?: number): Promise<StreamBlock>;
  nextEvent(name: string, timeoutMs?: number): Promise<StreamBlock>;
  waitClosed(timeoutMs?: number): Promise<boolean>;
  close(): void;
}

/**
 * Opens an SSE stream with fetch and turns the byte stream into event blocks.
 * Error responses (401, 404) are returned with their JSON body.
 */
async function openStream(baseUrl: string, path: string, cookie?: string): Promise<OpenStream> {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}${path}`, {
    headers: cookie ? { Cookie: cookie } : {},
    signal: controller.signal,
  });

  if (response.status !== 200) {
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    return {
      status: response.status,
      json,
      next: () => Promise.reject(new Error('No stream.')),
      nextEvent: () => Promise.reject(new Error('No stream.')),
      waitClosed: () => Promise.resolve(true),
      close: () => controller.abort(),
    };
  }

  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const queue: StreamBlock[] = [];
  const waiters: {
    resolve: (block: StreamBlock) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }[] = [];
  const closeWaiters: (() => void)[] = [];
  let buffer = '';
  let closed = false;

  function push(block: StreamBlock) {
    const waiter = waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(block);
    } else {
      queue.push(block);
    }
  }

  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index: number;
        while ((index = buffer.indexOf('\n\n')) !== -1) {
          push(parseBlock(buffer.slice(0, index)));
          buffer = buffer.slice(index + 2);
        }
      }
    } catch {
      // The stream was closed by the test or the server.
    }
    closed = true;
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('Stream closed before the expected event.'));
    }
    for (const resolve of closeWaiters.splice(0)) resolve();
  })();

  function next(timeoutMs = 3000): Promise<StreamBlock> {
    const queued = queue.shift();
    if (queued) return Promise.resolve(queued);
    if (closed) return Promise.reject(new Error('Stream is closed.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.findIndex((waiter) => waiter.timer === timer);
        if (index !== -1) waiters.splice(index, 1);
        reject(new Error('Timed out waiting for a live event.'));
      }, timeoutMs);
      waiters.push({ resolve, reject, timer });
    });
  }

  async function nextEvent(name: string, timeoutMs = 3000): Promise<StreamBlock> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const remaining = Math.max(1, deadline - Date.now());
      const block = await next(remaining);
      if (block.event === name) return block;
    }
  }

  function waitClosed(timeoutMs = 3000): Promise<boolean> {
    if (closed) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      closeWaiters.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  return {
    status: 200,
    json: null,
    next,
    nextEvent,
    waitClosed,
    close: () => controller.abort(),
  };
}

function setup(options: { heartbeatIntervalMs?: number } = {}) {
  const live = new LiveHub({ heartbeatIntervalMs: options.heartbeatIntervalMs ?? 30, retryMs: 10 });
  const authRepository = new FakeAuthRepository();
  const groupsRepository = new FakeGroupsRepository(authRepository);
  const expensesRepository = new FakeExpensesRepository(groupsRepository);
  const app = createApp({
    db: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    logErrors: false,
    auth: { repository: authRepository },
    groups: { repository: groupsRepository },
    expenses: { repository: expensesRepository },
    live,
  });

  let signupCount = 0;

  async function signUp(name: string): Promise<{ cookie: string; user: SignedUpUser }> {
    signupCount += 1;
    const email = `person${signupCount}@example.com`;
    const response = await request(app)
      .post('/api/auth/signup')
      .set('Host', TEST_HOST)
      .set('Origin', TEST_ORIGIN)
      .send({ name, email, password: PASSWORD });
    expect(response.status).toBe(201);
    return { cookie: sessionCookie(response), user: response.body.user as SignedUpUser };
  }

  function post(path: string, cookie?: string) {
    const req = request(app).post(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function put(path: string, cookie?: string) {
    const req = request(app).put(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function get(path: string, cookie?: string) {
    const req = request(app).get(path);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function remove(path: string, cookie?: string) {
    const req = request(app).delete(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  return { app, live, authRepository, expensesRepository, signUp, post, put, get, remove };
}

type Setup = ReturnType<typeof setup>;

async function createGroupWithMembers(setupResult: Setup) {
  const asha = await setupResult.signUp('Asha Rao');
  const ben = await setupResult.signUp('Ben Dsouza');
  const dave = await setupResult.signUp('Dave Pinto');

  const created = await setupResult.post('/api/groups', asha.cookie).send({ name: 'Goa Trip' });
  expect(created.status).toBe(201);
  const group = created.body.group as { id: string; name: string };

  const invite = await setupResult.post(`/api/groups/${group.id}/invites`, asha.cookie).send({});
  expect(invite.status).toBe(201);
  const accept = await setupResult
    .post(`/api/invites/${invite.body.invite.token}/accept`, ben.cookie)
    .send({});
  expect(accept.status).toBe(200);

  return { asha, ben, dave, group };
}

interface LiveContext extends Setup {
  baseUrl: string;
  open(path: string, cookie?: string): Promise<OpenStream>;
  stop(): Promise<void>;
}

const contexts: LiveContext[] = [];

async function startLiveApp(heartbeatIntervalMs = 30): Promise<LiveContext> {
  const setupResult = setup({ heartbeatIntervalMs });
  const server = setupResult.app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const streams: OpenStream[] = [];

  async function open(path: string, cookie?: string): Promise<OpenStream> {
    const stream = await openStream(baseUrl, path, cookie);
    streams.push(stream);
    return stream;
  }

  async function stop(): Promise<void> {
    for (const stream of streams) stream.close();
    setupResult.live.closeAll();
    await new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  }

  const context: LiveContext = { ...setupResult, baseUrl, open, stop };
  contexts.push(context);
  return context;
}

afterEach(async () => {
  for (const context of contexts.splice(0)) {
    await context.stop();
  }
});

async function readChange(stream: OpenStream): Promise<Record<string, unknown>> {
  const block = await stream.nextEvent('change');
  return JSON.parse(block.data) as Record<string, unknown>;
}

function bearer(cookie: string): string {
  return decodeURIComponent(cookie.slice('settled_session='.length));
}

describe('Live group updates', () => {
  it('rejects a missing session and a signed-in non-member', async () => {
    const ctx = await startLiveApp();
    const { dave, group } = await createGroupWithMembers(ctx);

    const signedOut = await ctx.open(`/api/groups/${group.id}/events`);
    expect(signedOut.status).toBe(401);
    expect((signedOut.json as { error: { code: string } }).error.code).toBe('unauthenticated');

    const outsider = await ctx.open(`/api/groups/${group.id}/events`, dave.cookie);
    expect(outsider.status).toBe(404);
    expect((outsider.json as { error: { code: string } }).error.code).toBe('group_not_found');

    const unknownGroup = await ctx.open(`/api/groups/${randomUUID()}/events`, dave.cookie);
    expect(unknownGroup.status).toBe(404);
  });

  it('sends change signals for expenses, payments, invites, members and UPI IDs', async () => {
    const ctx = await startLiveApp();
    const { asha, ben, dave, group } = await createGroupWithMembers(ctx);

    const ashaStream = await ctx.open(`/api/groups/${group.id}/events`, asha.cookie);
    expect(ashaStream.status).toBe(200);
    expect((await ashaStream.nextEvent('ready')).data).toBe('{}');
    const benStream = await ctx.open(`/api/groups/${group.id}/events`, ben.cookie);
    await benStream.nextEvent('ready');

    // A stream in another group must not get this group's change signals.
    const other = await ctx.post('/api/groups', asha.cookie).send({ name: 'Office Lunch' });
    expect(other.status).toBe(201);
    const otherGroupId = other.body.group.id as string;
    const otherStream = await ctx.open(`/api/groups/${otherGroupId}/events`, asha.cookie);
    await otherStream.nextEvent('ready');

    // Expense created.
    const expense = await ctx.post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Beach lunch',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id],
    });
    expect(expense.status).toBe(201);
    const expenseId = expense.body.expense.id as string;
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'expense',
        action: 'created',
        expenseId,
        actorId: asha.user.id,
      });
    }
    const otherBlock = await otherStream.next(1000);
    expect(otherBlock.event).not.toBe('change');

    // Expense updated by another member.
    const updated = await ctx
      .put(`/api/groups/${group.id}/expenses/${expenseId}`, ben.cookie)
      .send({
        description: 'Beach lunch and drinks',
        amountPaise: 9000,
        expenseDate: '2026-12-24',
        paidBy: asha.user.id,
        splitMethod: 'equal',
        participantIds: [asha.user.id, ben.user.id],
      });
    expect(updated.status).toBe(200);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'expense',
        action: 'updated',
        expenseId,
        actorId: ben.user.id,
      });
    }

    // Expense deleted.
    const removed = await ctx.remove(
      `/api/groups/${group.id}/expenses/${expenseId}`,
      asha.cookie,
    );
    expect(removed.status).toBe(204);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'expense',
        action: 'deleted',
        expenseId,
        actorId: asha.user.id,
      });
    }

    // Payment recorded.
    const payment = await ctx.post(`/api/groups/${group.id}/payments`, ben.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 500,
    });
    expect(payment.status).toBe(201);
    const paymentId = payment.body.payment.id as string;
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'payment',
        action: 'created',
        paymentId,
        actorId: ben.user.id,
      });
    }

    // UPI ID saved: every group the user is in gets the signal.
    const upi = await ctx.put('/api/me/upi', asha.cookie).send({ upiId: 'asha@okaxis' });
    expect(upi.status).toBe(200);
    for (const stream of [ashaStream, benStream, otherStream]) {
      expect(await readChange(stream)).toMatchObject({
        entity: 'upi',
        action: 'updated',
        actorId: asha.user.id,
      });
    }

    // Invite link created and revoked.
    const invite = await ctx.post(`/api/groups/${group.id}/invites`, asha.cookie).send({});
    expect(invite.status).toBe(201);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'invite',
        action: 'created',
        actorId: asha.user.id,
      });
    }
    const inviteId = invite.body.invite.id as string;
    const revoked = await ctx.remove(
      `/api/groups/${group.id}/invites/${inviteId}`,
      asha.cookie,
    );
    expect(revoked.status).toBe(204);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'invite',
        action: 'revoked',
        actorId: asha.user.id,
      });
    }

    // A new member joins with a fresh invite link.
    const fresh = await ctx.post(`/api/groups/${group.id}/invites`, asha.cookie).send({});
    expect(fresh.status).toBe(201);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({ entity: 'invite', action: 'created' });
    }
    const accepted = await ctx
      .post(`/api/invites/${fresh.body.invite.token}/accept`, dave.cookie)
      .send({});
    expect(accepted.status).toBe(200);
    for (const stream of [ashaStream, benStream]) {
      expect(await readChange(stream)).toMatchObject({
        groupId: group.id,
        entity: 'member',
        action: 'created',
        actorId: dave.user.id,
      });
    }

    // Dave is now a member, so he can connect to the group stream.
    const daveStream = await ctx.open(`/api/groups/${group.id}/events`, dave.cookie);
    expect(daveStream.status).toBe(200);
    await daveStream.nextEvent('ready');
  });

  it('sends heartbeats and closes the stream on logout', async () => {
    const ctx = await startLiveApp(25);
    const { asha, group } = await createGroupWithMembers(ctx);

    const stream = await ctx.open(`/api/groups/${group.id}/events`, asha.cookie);
    await stream.nextEvent('ready');
    const heartbeat = await stream.nextEvent('heartbeat', 1000);
    expect(heartbeat.event).toBe('heartbeat');

    const logout = await ctx.post('/api/auth/logout', asha.cookie).send({});
    expect(logout.status).toBe(204);

    const expired = await stream.nextEvent('expired', 1000);
    expect(expired.event).toBe('expired');
    expect(await stream.waitClosed(1000)).toBe(true);
    expect(ctx.live.subscriberCount(group.id)).toBe(0);

    const again = await ctx.open(`/api/groups/${group.id}/events`, asha.cookie);
    expect(again.status).toBe(401);
  });

  it('closes the stream when the session expires', async () => {
    const ctx = await startLiveApp(25);
    const { asha, group } = await createGroupWithMembers(ctx);
    ctx.authRepository.setSessionExpiry(
      hashSessionToken(bearer(asha.cookie)),
      new Date(Date.now() + 500),
    );

    const stream = await ctx.open(`/api/groups/${group.id}/events`, asha.cookie);
    expect(stream.status).toBe(200);
    const expired = await stream.nextEvent('expired', 2000);
    expect(expired.event).toBe('expired');
    expect(await stream.waitClosed(1000)).toBe(true);
    expect(ctx.live.subscriberCount(group.id)).toBe(0);
  });
});
