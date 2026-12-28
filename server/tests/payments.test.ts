import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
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

function setup() {
  const authRepository = new FakeAuthRepository();
  const groupsRepository = new FakeGroupsRepository(authRepository);
  const expensesRepository = new FakeExpensesRepository(groupsRepository);
  const app = createApp({
    db: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    logErrors: false,
    auth: { repository: authRepository },
    groups: { repository: groupsRepository },
    expenses: { repository: expensesRepository },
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

  function get(path: string, cookie?: string) {
    const req = request(app).get(path);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  return { app, authRepository, groupsRepository, expensesRepository, signUp, post, get };
}

async function createGroupFor(
  post: ReturnType<typeof setup>['post'],
  cookie: string,
): Promise<{ id: string; name: string }> {
  const response = await post('/api/groups', cookie).send({ name: 'Goa Trip' });
  expect(response.status).toBe(201);
  return response.body.group;
}

async function addMemberTo(
  post: ReturnType<typeof setup>['post'],
  ownerCookie: string,
  memberCookie: string,
  groupId: string,
): Promise<void> {
  const invite = await post(`/api/groups/${groupId}/invites`, ownerCookie).send({});
  expect(invite.status).toBe(201);
  const accept = await post(`/api/invites/${invite.body.invite.token}/accept`, memberCookie).send({});
  expect(accept.status).toBe(200);
  expect(accept.body.added).toBe(true);
}

interface Fixture {
  setupResult: ReturnType<typeof setup>;
  asha: { cookie: string; user: SignedUpUser };
  ben: { cookie: string; user: SignedUpUser };
  chitra: { cookie: string; user: SignedUpUser };
  dave: { cookie: string; user: SignedUpUser };
  group: { id: string; name: string };
}

async function makeGroup(): Promise<Fixture> {
  const setupResult = setup();
  const { signUp, post } = setupResult;
  const asha = await signUp('Asha Rao');
  const ben = await signUp('Ben Dsouza');
  const chitra = await signUp('Chitra Nair');
  const dave = await signUp('Dave Pinto');
  const group = await createGroupFor(post, asha.cookie);
  await addMemberTo(post, asha.cookie, ben.cookie, group.id);
  await addMemberTo(post, asha.cookie, chitra.cookie, group.id);
  return { setupResult, asha, ben, chitra, dave, group };
}

describe('Settle-up and payments', () => {
  it('requires sign-in for settle-up and payment routes', async () => {
    const { post, get } = setup();
    const groupId = randomUUID();

    const requests = [
      await get(`/api/groups/${groupId}/settle-up`),
      await get(`/api/groups/${groupId}/payments`),
      await post(`/api/groups/${groupId}/payments`).send({}),
    ];

    for (const response of requests) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthenticated');
    }
  });

  it('returns an empty settle-up list for a group with no expenses', async () => {
    const { setupResult, asha, group } = await makeGroup();
    const response = await setupResult.get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ transfers: [] });
  });

  it('records payments, updates balances, and shortens the settle-up list', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get } = setupResult;

    const expense = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Beach lunch',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    expect(expense.status).toBe(201);

    const before = await get(`/api/groups/${group.id}/settle-up`, ben.cookie);
    expect(before.status).toBe(200);
    expect(before.body.transfers).toEqual([
      { fromUserId: ben.user.id, toUserId: asha.user.id, amountPaise: 3000, toUpiId: null },
      { fromUserId: chitra.user.id, toUserId: asha.user.id, amountPaise: 3000, toUpiId: null },
    ]);

    // Ben records his own payment.
    const benPays = await post(`/api/groups/${group.id}/payments`, ben.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(benPays.status).toBe(201);
    expect(benPays.body.payment).toEqual({
      id: expect.any(String),
      groupId: group.id,
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
      recordedBy: ben.user.id,
      createdAt: expect.any(String),
    });

    const afterOne = await get(`/api/groups/${group.id}/balances`, chitra.cookie);
    expect(afterOne.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 3000 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);
    const settleOne = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settleOne.body.transfers).toEqual([
      { fromUserId: chitra.user.id, toUserId: asha.user.id, amountPaise: 3000, toUpiId: null },
    ]);

    // Asha records a payment that Chitra made to her.
    const chitraPays = await post(`/api/groups/${group.id}/payments`, asha.cookie).send({
      fromUserId: chitra.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(chitraPays.status).toBe(201);
    expect(chitraPays.body.payment.recordedBy).toBe(asha.user.id);
    expect(chitraPays.body.payment.fromUserId).toBe(chitra.user.id);

    const afterBoth = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(afterBoth.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 0 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);
    const settleBoth = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settleBoth.body.transfers).toEqual([]);
    expect(
      afterBoth.body.balances.reduce(
        (total: number, row: { netPaise: number }) => total + row.netPaise,
        0,
      ),
    ).toBe(0);

    const history = await get(`/api/groups/${group.id}/payments`, ben.cookie);
    expect(history.status).toBe(200);
    expect(history.body.payments).toEqual([
      chitraPays.body.payment,
      benPays.body.payment,
    ]);
  });

  it('keeps recorded payments when expenses change later', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get } = setupResult;

    const expense = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Beach lunch',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    expect(expense.status).toBe(201);

    const payment = await post(`/api/groups/${group.id}/payments`, ben.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(payment.status).toBe(201);

    const remove = await request(setupResult.app)
      .delete(`/api/groups/${group.id}/expenses/${expense.body.expense.id}`)
      .set('Host', TEST_HOST)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', asha.cookie);
    expect(remove.status).toBe(204);

    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: -3000 },
      { userId: ben.user.id, netPaise: 3000 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);

    const settle = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settle.body.transfers).toEqual([
      { fromUserId: asha.user.id, toUserId: ben.user.id, amountPaise: 3000, toUpiId: null },
    ]);

    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([payment.body.payment]);
  });

  it('allows a payment of any amount between two different members', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get } = setupResult;

    const payment = await post(`/api/groups/${group.id}/payments`, asha.cookie).send({
      fromUserId: asha.user.id,
      toUserId: ben.user.id,
      amountPaise: 12345,
    });
    expect(payment.status).toBe(201);

    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 12345 },
      { userId: ben.user.id, netPaise: -12345 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);

    const settle = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settle.body.transfers).toEqual([
      { fromUserId: ben.user.id, toUserId: asha.user.id, amountPaise: 12345, toUpiId: null },
    ]);
  });

  it('validates payment input and saves nothing on error', async () => {
    const { setupResult, asha, ben, chitra, dave, group } = await makeGroup();
    const { post, get } = setupResult;

    const valid = {
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 1000,
    };
    const cases: { body: Record<string, unknown>; field: string }[] = [
      { body: { ...valid, fromUserId: randomUUID() }, field: 'fromUserId' },
      { body: { ...valid, fromUserId: 'not-a-uuid' }, field: 'fromUserId' },
      { body: { ...valid, fromUserId: dave.user.id }, field: 'fromUserId' },
      { body: { toUserId: asha.user.id, amountPaise: 1000 }, field: 'fromUserId' },
      { body: { ...valid, toUserId: randomUUID() }, field: 'toUserId' },
      { body: { ...valid, toUserId: 'not-a-uuid' }, field: 'toUserId' },
      { body: { ...valid, toUserId: dave.user.id }, field: 'toUserId' },
      { body: { ...valid, toUserId: ben.user.id }, field: 'toUserId' },
      { body: { fromUserId: asha.user.id, amountPaise: 1000 }, field: 'toUserId' },
      { body: { ...valid, amountPaise: 0 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: -50 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 10.5 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: '1000' }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 1_000_000_001 }, field: 'amountPaise' },
      { body: { fromUserId: ben.user.id, toUserId: asha.user.id }, field: 'amountPaise' },
    ];

    for (const testCase of cases) {
      const response = await post(`/api/groups/${group.id}/payments`, asha.cookie).send(
        testCase.body,
      );
      expect(response.status, JSON.stringify(testCase.body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields[testCase.field], JSON.stringify(testCase.body)).toEqual(
        expect.any(String),
      );
    }

    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([]);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 0 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);
    void setupResult.expensesRepository;
  });

  it('hides settle-up and payments from non-members and blocks recording', async () => {
    const { setupResult, asha, ben, chitra, dave, group } = await makeGroup();
    const { post, get } = setupResult;

    const payment = await post(`/api/groups/${group.id}/payments`, asha.cookie).send({
      fromUserId: ben.user.id,
      toUserId: chitra.user.id,
      amountPaise: 2500,
    });
    expect(payment.status).toBe(201);

    const list = await get(`/api/groups/${group.id}/payments`, dave.cookie);
    expect(list.status).toBe(404);
    expect(list.body.error.code).toBe('group_not_found');

    const settle = await get(`/api/groups/${group.id}/settle-up`, dave.cookie);
    expect(settle.status).toBe(404);
    expect(settle.body.error.code).toBe('group_not_found');

    const record = await post(`/api/groups/${group.id}/payments`, dave.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 500,
    });
    expect(record.status).toBe(404);
    expect(record.body.error.code).toBe('group_not_found');

    const unknown = await get(`/api/groups/${randomUUID()}/settle-up`, dave.cookie);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('group_not_found');

    const malformed = await get('/api/groups/not-a-uuid/payments', dave.cookie);
    expect(malformed.status).toBe(404);
    expect(malformed.body.error.code).toBe('group_not_found');

    expect(setupResult.expensesRepository.countPayments()).toBe(1);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([payment.body.payment]);
  });

  it('checks Origin when recording a payment', async () => {
    const { setupResult, asha, ben, group } = await makeGroup();
    const { app, post, get } = setupResult;

    const evil = await request(app)
      .post(`/api/groups/${group.id}/payments`)
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie)
      .send({ fromUserId: ben.user.id, toUserId: asha.user.id, amountPaise: 1000 });
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('invalid_origin');
    expect(setupResult.expensesRepository.countPayments()).toBe(0);

    const good = await post(`/api/groups/${group.id}/payments`, asha.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 1000,
    });
    expect(good.status).toBe(201);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([good.body.payment]);
  });
});
