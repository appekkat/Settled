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

  return { app, authRepository, expensesRepository, signUp, post, get };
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

  const created = await post('/api/groups', asha.cookie).send({ name: 'Goa Trip' });
  expect(created.status).toBe(201);
  const group = created.body.group as { id: string; name: string };

  for (const member of [ben, chitra]) {
    const invite = await post(`/api/groups/${group.id}/invites`, asha.cookie).send({});
    expect(invite.status).toBe(201);
    const accept = await post(`/api/invites/${invite.body.invite.token}/accept`, member.cookie).send(
      {},
    );
    expect(accept.status).toBe(200);
  }

  // Asha pays 90 rupees for three people: Ben and Chitra each owe Asha 30.
  const expense = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
    description: 'Beach lunch',
    amountPaise: 9000,
    expenseDate: '2026-12-24',
    paidBy: asha.user.id,
    splitMethod: 'equal',
    participantIds: [asha.user.id, ben.user.id, chitra.user.id],
  });
  expect(expense.status).toBe(201);

  return { setupResult, asha, ben, chitra, dave, group };
}

describe('Receiver "Got it" settlement confirmation', () => {
  it('lets the receiver confirm a current line and records the payment once', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get, expensesRepository } = setupResult;

    const confirmed = await post(`/api/groups/${group.id}/settle-up/confirm`, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.payment).toEqual({
      id: expect.any(String),
      groupId: group.id,
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
      recordedBy: asha.user.id,
      createdAt: expect.any(String),
    });
    // A confirmed payment carries no "verified" flag of any kind.
    expect(Object.keys(confirmed.body.payment).sort()).toEqual([
      'amountPaise',
      'createdAt',
      'fromUserId',
      'groupId',
      'id',
      'recordedBy',
      'toUserId',
    ]);

    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 3000 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);

    const settle = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settle.body.transfers).toEqual([
      {
        fromUserId: chitra.user.id,
        toUserId: asha.user.id,
        amountPaise: 3000,
        toUpiId: null,
      },
    ]);

    const history = await get(`/api/groups/${group.id}/payments`, ben.cookie);
    expect(history.body.payments).toEqual([confirmed.body.payment]);
    expect(expensesRepository.countPayments()).toBe(1);
  });

  it('does not let the payer, a third member or a non-member confirm a line', async () => {
    const { setupResult, asha, ben, chitra, dave, group } = await makeGroup();
    const { post, get, expensesRepository } = setupResult;
    const path = `/api/groups/${group.id}/settle-up/confirm`;

    // Ben is the payer, not the receiver. The server treats the session user
    // as the receiver, so a line from Ben to Ben is not allowed.
    const payerTries = await post(path, ben.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(payerTries.status).toBe(400);
    expect(payerTries.body.error.fields.fromUserId).toBeDefined();

    // Ben cannot spoof the receiver with a toUserId field in the body.
    const payerSpoof = await post(path, ben.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(payerSpoof.status).toBe(400);
    expect(payerSpoof.body.error.fields.fromUserId).toBeDefined();

    // Chitra is in the group, but Ben does not owe Chitra.
    const thirdMember = await post(path, chitra.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(thirdMember.status).toBe(409);
    expect(thirdMember.body.error.code).toBe('settlement_not_pending');

    // The receiver cannot confirm a line from themself.
    const self = await post(path, asha.cookie).send({
      fromUserId: asha.user.id,
      amountPaise: 3000,
    });
    expect(self.status).toBe(400);
    expect(self.body.error.fields.fromUserId).toBeDefined();

    // Dave is not in the group, so the route hides it.
    const outsider = await post(path, dave.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(outsider.status).toBe(404);
    expect(outsider.body.error.code).toBe('group_not_found');

    // No session at all.
    const signedOut = await post(path).send({ fromUserId: ben.user.id, amountPaise: 3000 });
    expect(signedOut.status).toBe(401);
    expect(signedOut.body.error.code).toBe('unauthenticated');

    expect(expensesRepository.countPayments()).toBe(0);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([]);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 6000 },
      { userId: ben.user.id, netPaise: -3000 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);
  });

  it('checks the current amount and prevents double recording', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get, expensesRepository } = setupResult;
    const path = `/api/groups/${group.id}/settle-up/confirm`;

    // The old amount is rejected and nothing is saved.
    const oldAmount = await post(path, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 2900,
    });
    expect(oldAmount.status).toBe(409);
    expect(oldAmount.body.error.code).toBe('settlement_amount_changed');
    expect(expensesRepository.countPayments()).toBe(0);

    // The current amount is accepted.
    const first = await post(path, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(first.status).toBe(201);

    // The same line again is rejected: it is already recorded.
    const duplicate = await post(path, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('settlement_not_pending');

    // Chitra's line is still open and can be confirmed once.
    const second = await post(path, asha.cookie).send({
      fromUserId: chitra.user.id,
      amountPaise: 3000,
    });
    expect(second.status).toBe(201);
    const secondAgain = await post(path, asha.cookie).send({
      fromUserId: chitra.user.id,
      amountPaise: 3000,
    });
    expect(secondAgain.status).toBe(409);

    expect(expensesRepository.countPayments()).toBe(2);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toHaveLength(2);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 0 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);
    const settle = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settle.body.transfers).toEqual([]);
  });

  it('records only once when two confirmations arrive together', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get, expensesRepository } = setupResult;
    const path = `/api/groups/${group.id}/settle-up/confirm`;
    const body = { fromUserId: ben.user.id, amountPaise: 3000 };

    const [one, two] = await Promise.all([
      post(path, asha.cookie).send(body),
      post(path, asha.cookie).send(body),
    ]);
    expect([one.status, two.status].sort()).toEqual([201, 409]);

    expect(expensesRepository.countPayments()).toBe(1);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toHaveLength(1);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 3000 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);
  });

  it('validates confirmation input and saves nothing on error', async () => {
    const { setupResult, asha, ben, dave, group } = await makeGroup();
    const { post, get, expensesRepository } = setupResult;
    const path = `/api/groups/${group.id}/settle-up/confirm`;
    const valid = { fromUserId: ben.user.id, amountPaise: 3000 };

    const cases: { body: Record<string, unknown>; field: string }[] = [
      { body: { ...valid, fromUserId: randomUUID() }, field: 'fromUserId' },
      { body: { ...valid, fromUserId: 'not-a-uuid' }, field: 'fromUserId' },
      { body: { ...valid, fromUserId: dave.user.id }, field: 'fromUserId' },
      { body: { ...valid, fromUserId: undefined }, field: 'fromUserId' },
      { body: { ...valid, amountPaise: 0 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: -3000 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 3000.5 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: '3000' }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 1_000_000_001 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: undefined }, field: 'amountPaise' },
    ];

    for (const testCase of cases) {
      const response = await post(path, asha.cookie).send(testCase.body);
      expect(response.status, JSON.stringify(testCase.body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields[testCase.field], JSON.stringify(testCase.body)).toBeDefined();
    }

    expect(expensesRepository.countPayments()).toBe(0);
    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toEqual([]);
  });

  it('keeps manual record payment for cash and part payments', async () => {
    const { setupResult, asha, ben, chitra, group } = await makeGroup();
    const { post, get } = setupResult;
    const confirmPath = `/api/groups/${group.id}/settle-up/confirm`;

    // Ben pays 10 rupees by cash. Anyone can record this manual part payment.
    const manual = await post(`/api/groups/${group.id}/payments`, ben.cookie).send({
      fromUserId: ben.user.id,
      toUserId: asha.user.id,
      amountPaise: 1000,
    });
    expect(manual.status).toBe(201);
    expect(manual.body.payment.recordedBy).toBe(ben.user.id);

    const settle = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(settle.body.transfers).toEqual([
      {
        fromUserId: chitra.user.id,
        toUserId: asha.user.id,
        amountPaise: 3000,
        toUpiId: null,
      },
      {
        fromUserId: ben.user.id,
        toUserId: asha.user.id,
        amountPaise: 2000,
        toUpiId: null,
      },
    ]);

    // The old 30 rupee line is no longer current, so "Got it" rejects it.
    const stale = await post(confirmPath, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 3000,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('settlement_amount_changed');

    // The receiver confirms the new 20 rupee line once.
    const confirmed = await post(confirmPath, asha.cookie).send({
      fromUserId: ben.user.id,
      amountPaise: 2000,
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.payment.amountPaise).toBe(2000);
    expect(confirmed.body.payment.toUserId).toBe(asha.user.id);
    expect(confirmed.body.payment.recordedBy).toBe(asha.user.id);

    const history = await get(`/api/groups/${group.id}/payments`, asha.cookie);
    expect(history.body.payments).toHaveLength(2);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 3000 },
      { userId: ben.user.id, netPaise: 0 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);
  });
});
