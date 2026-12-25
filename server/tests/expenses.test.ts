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

interface ExpenseBody {
  description: string;
  amountPaise: number;
  expenseDate: string;
  paidBy: string;
  splitMethod: string;
  participantIds: string[];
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

  function put(path: string, cookie?: string) {
    const req = request(app).put(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function del(path: string, cookie?: string) {
    const req = request(app).delete(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function get(path: string, cookie?: string) {
    const req = request(app).get(path);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  return { app, authRepository, groupsRepository, expensesRepository, signUp, post, put, del, get };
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

function sumShares(expense: { splits: { sharePaise: number }[] }): number {
  return expense.splits.reduce((total, split) => total + split.sharePaise, 0);
}

describe('Expenses', () => {
  it('requires sign-in for every expense and balance route', async () => {
    const { post, put, del, get } = setup();
    const groupId = randomUUID();
    const expenseId = randomUUID();

    const requests = [
      await get(`/api/groups/${groupId}/expenses`),
      await post(`/api/groups/${groupId}/expenses`).send({}),
      await put(`/api/groups/${groupId}/expenses/${expenseId}`).send({}),
      await del(`/api/groups/${groupId}/expenses/${expenseId}`),
      await get(`/api/groups/${groupId}/balances`),
    ];

    for (const response of requests) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthenticated');
    }
  });

  it('creates an expense with an equal split that adds up to the total', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: '  Dinner at the beach shack  ',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [chitra.user.id, asha.user.id, ben.user.id],
    });

    expect(response.status).toBe(201);
    const expense = response.body.expense;
    expect(expense).toEqual({
      id: expect.any(String),
      groupId: group.id,
      description: 'Dinner at the beach shack',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      splitMethod: 'equal',
      paidBy: asha.user.id,
      createdBy: asha.user.id,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      splits: [
        { userId: asha.user.id, sharePaise: 3334, percentBp: null },
        { userId: ben.user.id, sharePaise: 3333, percentBp: null },
        { userId: chitra.user.id, sharePaise: 3333, percentBp: null },
      ],
    });
    expect(sumShares(expense)).toBe(expense.amountPaise);

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.status).toBe(200);
    expect(list.body.expenses).toEqual([expense]);
  });

  it('keeps whole paise when a small amount does not divide evenly', async () => {
    const { signUp, post } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Wafer',
      amountPaise: 5,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });

    expect(response.status).toBe(201);
    expect(response.body.expense.splits.map((split: { sharePaise: number }) => split.sharePaise)).toEqual([
      2, 2, 1,
    ]);
    expect(sumShares(response.body.expense)).toBe(5);
  });

  it('lets the payer stay out of the split and shows balances that add up to zero', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const created = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Auto ride for two',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [ben.user.id, chitra.user.id],
    });
    expect(created.status).toBe(201);
    expect(created.body.expense.splits).toEqual([
      { userId: ben.user.id, sharePaise: 5000, percentBp: null },
      { userId: chitra.user.id, sharePaise: 5000, percentBp: null },
    ]);
    expect(sumShares(created.body.expense)).toBe(10000);

    const balances = await get(`/api/groups/${group.id}/balances`, ben.cookie);
    expect(balances.status).toBe(200);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 10000 },
      { userId: ben.user.id, netPaise: -5000 },
      { userId: chitra.user.id, netPaise: -5000 },
    ]);
    const netSum = balances.body.balances.reduce(
      (total: number, row: { netPaise: number }) => total + row.netPaise,
      0,
    );
    expect(netSum).toBe(0);
  });

  it('computes net balances from several expenses', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const first = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Beach lunch',
      amountPaise: 30000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    expect(first.status).toBe(201);
    expect(sumShares(first.body.expense)).toBe(30000);

    const second = await post(`/api/groups/${group.id}/expenses`, ben.cookie).send({
      description: 'Cab',
      amountPaise: 6000,
      expenseDate: '2026-12-25',
      paidBy: ben.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id],
    });
    expect(second.status).toBe(201);

    const balances = await get(`/api/groups/${group.id}/balances`, chitra.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 17000 },
      { userId: ben.user.id, netPaise: -7000 },
      { userId: chitra.user.id, netPaise: -10000 },
    ]);
    expect(
      balances.body.balances.reduce(
        (total: number, row: { netPaise: number }) => total + row.netPaise,
        0,
      ),
    ).toBe(0);
  });

  it('creates an exact split whose shares add up to the total', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Cab and snacks',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'exact',
      // Sent out of join order on purpose. The reply keeps join order.
      splits: [
        { userId: chitra.user.id, sharePaise: 5000 },
        { userId: asha.user.id, sharePaise: 2000 },
        { userId: ben.user.id, sharePaise: 3000 },
      ],
    });

    expect(response.status).toBe(201);
    expect(response.body.expense.splitMethod).toBe('exact');
    expect(response.body.expense.splits).toEqual([
      { userId: asha.user.id, sharePaise: 2000, percentBp: null },
      { userId: ben.user.id, sharePaise: 3000, percentBp: null },
      { userId: chitra.user.id, sharePaise: 5000, percentBp: null },
    ]);
    expect(sumShares(response.body.expense)).toBe(10000);

    const balances = await get(`/api/groups/${group.id}/balances`, chitra.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 8000 },
      { userId: ben.user.id, netPaise: -3000 },
      { userId: chitra.user.id, netPaise: -5000 },
    ]);
  });

  it('rejects exact splits with bad shares or a wrong total and saves nothing', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const base = {
      description: 'Cab',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'exact',
    };
    const goodSplits = [
      { userId: asha.user.id, sharePaise: 2000 },
      { userId: ben.user.id, sharePaise: 3000 },
      { userId: chitra.user.id, sharePaise: 5000 },
    ];

    const cases: Record<string, unknown>[] = [
      { ...base, splits: [{ userId: asha.user.id, sharePaise: 9999 }] },
      {
        ...base,
        splits: [
          { userId: asha.user.id, sharePaise: 2000 },
          { userId: ben.user.id, sharePaise: 3000 },
          { userId: chitra.user.id, sharePaise: 4999 },
        ],
      },
      { ...base, splits: [{ userId: asha.user.id, sharePaise: 0 }, { userId: ben.user.id, sharePaise: 10000 }] },
      { ...base, splits: [{ userId: asha.user.id, sharePaise: -100 }, { userId: ben.user.id, sharePaise: 10100 }] },
      { ...base, splits: [{ userId: asha.user.id, sharePaise: 10000.5 }] },
      { ...base, splits: [{ userId: asha.user.id, sharePaise: '10000' }] },
      { ...base, splits: [{ userId: asha.user.id, sharePaise: 1_000_000_001 }] },
      {
        ...base,
        splits: [
          { userId: asha.user.id, sharePaise: 5000 },
          { userId: asha.user.id, sharePaise: 5000 },
        ],
      },
      { ...base, splits: [{ userId: randomUUID(), sharePaise: 10000 }] },
      { ...base, splits: [] },
      { ...base },
      // The exact split body needs splits, not participantIds.
      { ...base, participantIds: [asha.user.id, ben.user.id, chitra.user.id] },
    ];

    for (const body of cases) {
      const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields.splits, JSON.stringify(body)).toEqual(expect.any(String));
    }

    // A valid exact split still works and its shares add to the total.
    const good = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      ...base,
      splits: goodSplits,
    });
    expect(good.status).toBe(201);
    expect(sumShares(good.body.expense)).toBe(10000);

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toHaveLength(1);
  });

  it('creates a percentage split and gives leftover paise to the largest remainder', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Breakfast',
      amountPaise: 1000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'percentage',
      splits: [
        { userId: asha.user.id, percentBp: 3333 },
        { userId: ben.user.id, percentBp: 3333 },
        { userId: chitra.user.id, percentBp: 3334 },
      ],
    });

    expect(response.status).toBe(201);
    expect(response.body.expense.splitMethod).toBe('percentage');
    expect(response.body.expense.splits).toEqual([
      { userId: asha.user.id, sharePaise: 333, percentBp: 3333 },
      { userId: ben.user.id, sharePaise: 333, percentBp: 3333 },
      { userId: chitra.user.id, sharePaise: 334, percentBp: 3334 },
    ]);
    expect(sumShares(response.body.expense)).toBe(1000);

    const balances = await get(`/api/groups/${group.id}/balances`, ben.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 667 },
      { userId: ben.user.id, netPaise: -333 },
      { userId: chitra.user.id, netPaise: -334 },
    ]);
  });

  it('rejects percentages with a bad sum, range, or a zero paise share', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const base = {
      description: 'Breakfast',
      amountPaise: 1000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'percentage',
    };

    const cases: Record<string, unknown>[] = [
      { ...base, splits: [{ userId: asha.user.id, percentBp: 5000 }, { userId: ben.user.id, percentBp: 4999 }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: 5001 }, { userId: ben.user.id, percentBp: 5000 }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: 0 }, { userId: ben.user.id, percentBp: 10000 }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: 10001 }, { userId: ben.user.id, percentBp: 1 }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: 3333.5 }, { userId: ben.user.id, percentBp: 6666.5 }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: '10000' }] },
      { ...base, splits: [{ userId: asha.user.id, percentBp: 10000 }, { userId: asha.user.id, percentBp: 1 }] },
      { ...base, splits: [{ userId: randomUUID(), percentBp: 10000 }] },
      { ...base, splits: [] },
      { ...base },
      // 1 paise split 50/50 leaves one person with 0 paise, which is not allowed.
      { ...base, amountPaise: 1, splits: [{ userId: asha.user.id, percentBp: 5000 }, { userId: ben.user.id, percentBp: 5000 }] },
    ];

    for (const body of cases) {
      const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields.splits, JSON.stringify(body)).toEqual(expect.any(String));
    }

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toEqual([]);
  });

  it('lets a member change the split method when editing an expense', async () => {
    const { signUp, post, put, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const created = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Dinner',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id;

    const toPercent = await put(`/api/groups/${group.id}/expenses/${expenseId}`, ben.cookie).send({
      description: 'Dinner',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'percentage',
      splits: [
        { userId: asha.user.id, percentBp: 6000 },
        { userId: ben.user.id, percentBp: 4000 },
      ],
    });
    expect(toPercent.status).toBe(200);
    expect(toPercent.body.expense.splitMethod).toBe('percentage');
    expect(toPercent.body.expense.splits).toEqual([
      { userId: asha.user.id, sharePaise: 6000, percentBp: 6000 },
      { userId: ben.user.id, sharePaise: 4000, percentBp: 4000 },
    ]);
    expect(sumShares(toPercent.body.expense)).toBe(10000);

    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 4000 },
      { userId: ben.user.id, netPaise: -4000 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);

    const toExact = await put(`/api/groups/${group.id}/expenses/${expenseId}`, chitra.cookie).send({
      description: 'Dinner',
      amountPaise: 10000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'exact',
      splits: [
        { userId: asha.user.id, sharePaise: 2500 },
        { userId: ben.user.id, sharePaise: 3500 },
        { userId: chitra.user.id, sharePaise: 4000 },
      ],
    });
    expect(toExact.status).toBe(200);
    expect(toExact.body.expense.splitMethod).toBe('exact');
    expect(toExact.body.expense.splits).toEqual([
      { userId: asha.user.id, sharePaise: 2500, percentBp: null },
      { userId: ben.user.id, sharePaise: 3500, percentBp: null },
      { userId: chitra.user.id, sharePaise: 4000, percentBp: null },
    ]);
    expect(sumShares(toExact.body.expense)).toBe(10000);
  });

  it('validates the expense input and saves nothing on error', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const valid: ExpenseBody = {
      description: 'Dinner',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    };

    function withoutKey(key: keyof ExpenseBody): Record<string, unknown> {
      const copy: Record<string, unknown> = { ...valid };
      delete copy[key];
      return copy;
    }

    const cases: { body: Record<string, unknown>; field: string }[] = [
      { body: { ...valid, description: '   ' }, field: 'description' },
      { body: { ...valid, description: 'x'.repeat(121) }, field: 'description' },
      { body: { ...valid, description: 42 }, field: 'description' },
      { body: withoutKey('description'), field: 'description' },
      { body: { ...valid, amountPaise: 0 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: -100 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 10.5 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: '1000' }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 1_000_000_001 }, field: 'amountPaise' },
      { body: { ...valid, amountPaise: 2 }, field: 'amountPaise' },
      { body: withoutKey('amountPaise'), field: 'amountPaise' },
      { body: { ...valid, expenseDate: '24-12-2026' }, field: 'expenseDate' },
      { body: { ...valid, expenseDate: '2026-02-30' }, field: 'expenseDate' },
      { body: { ...valid, expenseDate: '2026-13-01' }, field: 'expenseDate' },
      { body: { ...valid, expenseDate: '' }, field: 'expenseDate' },
      { body: withoutKey('expenseDate'), field: 'expenseDate' },
      { body: { ...valid, paidBy: randomUUID() }, field: 'paidBy' },
      { body: { ...valid, paidBy: 'not-a-uuid' }, field: 'paidBy' },
      { body: withoutKey('paidBy'), field: 'paidBy' },
      { body: { ...valid, splitMethod: 'ratio' }, field: 'splitMethod' },
      { body: withoutKey('splitMethod'), field: 'splitMethod' },
      { body: { ...valid, splitMethod: 'exact' }, field: 'splits' },
      { body: { ...valid, splitMethod: 'percentage' }, field: 'splits' },
      { body: { ...valid, participantIds: [] }, field: 'participantIds' },
      { body: { ...valid, participantIds: [asha.user.id, asha.user.id] }, field: 'participantIds' },
      { body: { ...valid, participantIds: [randomUUID()] }, field: 'participantIds' },
      { body: { ...valid, participantIds: ['not-a-uuid'] }, field: 'participantIds' },
      { body: { ...valid, participantIds: 'everyone' }, field: 'participantIds' },
      { body: withoutKey('participantIds'), field: 'participantIds' },
    ];

    for (const testCase of cases) {
      const response = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send(
        testCase.body,
      );
      expect(response.status, JSON.stringify(testCase.body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields[testCase.field], JSON.stringify(testCase.body)).toEqual(
        expect.any(String),
      );
    }

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toEqual([]);
    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances.every((row: { netPaise: number }) => row.netPaise === 0)).toBe(
      true,
    );
  });

  it('lets any member edit an expense and replaces its splits', async () => {
    const { signUp, post, put, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const created = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Dinner',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id;

    const updated = await put(`/api/groups/${group.id}/expenses/${expenseId}`, ben.cookie).send({
      description: 'Cab to the airport',
      amountPaise: 12000,
      expenseDate: '2026-12-01',
      paidBy: ben.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id],
    });

    expect(updated.status).toBe(200);
    expect(updated.body.expense).toEqual({
      id: expenseId,
      groupId: group.id,
      description: 'Cab to the airport',
      amountPaise: 12000,
      expenseDate: '2026-12-01',
      splitMethod: 'equal',
      paidBy: ben.user.id,
      createdBy: asha.user.id,
      createdAt: created.body.expense.createdAt,
      updatedAt: expect.any(String),
      splits: [
        { userId: asha.user.id, sharePaise: 6000, percentBp: null },
        { userId: ben.user.id, sharePaise: 6000, percentBp: null },
      ],
    });
    expect(sumShares(updated.body.expense)).toBe(12000);

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toEqual([updated.body.expense]);

    const balances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(balances.body.balances).toEqual([
      { userId: asha.user.id, netPaise: -6000 },
      { userId: ben.user.id, netPaise: 6000 },
      { userId: chitra.user.id, netPaise: 0 },
    ]);
  });

  it('returns 404 for an unknown or malformed expense on edit and delete', async () => {
    const { signUp, post, put, del } = setup();
    const asha = await signUp('Asha Rao');
    const group = await createGroupFor(post, asha.cookie);

    const body = {
      description: 'Dinner',
      amountPaise: 1000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id],
    };

    for (const expenseId of [randomUUID(), 'not-a-uuid']) {
      const update = await put(`/api/groups/${group.id}/expenses/${expenseId}`, asha.cookie).send(
        body,
      );
      expect(update.status).toBe(404);
      expect(update.body.error.code).toBe('expense_not_found');

      const remove = await del(`/api/groups/${group.id}/expenses/${expenseId}`, asha.cookie);
      expect(remove.status).toBe(404);
      expect(remove.body.error.code).toBe('expense_not_found');
    }
  });

  it('deletes an expense and updates the balances', async () => {
    const { signUp, post, del, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    await addMemberTo(post, asha.cookie, ben.cookie, group.id);
    await addMemberTo(post, asha.cookie, chitra.cookie, group.id);

    const first = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Beach lunch',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id, ben.user.id, chitra.user.id],
    });
    const second = await post(`/api/groups/${group.id}/expenses`, ben.cookie).send({
      description: 'Snacks',
      amountPaise: 5000,
      expenseDate: '2026-12-25',
      paidBy: ben.user.id,
      splitMethod: 'equal',
      participantIds: [ben.user.id, chitra.user.id],
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const before = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(before.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 6000 },
      { userId: ben.user.id, netPaise: -500 },
      { userId: chitra.user.id, netPaise: -5500 },
    ]);

    const remove = await del(
      `/api/groups/${group.id}/expenses/${second.body.expense.id}`,
      chitra.cookie,
    );
    expect(remove.status).toBe(204);

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toEqual([first.body.expense]);

    const after = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(after.body.balances).toEqual([
      { userId: asha.user.id, netPaise: 6000 },
      { userId: ben.user.id, netPaise: -3000 },
      { userId: chitra.user.id, netPaise: -3000 },
    ]);

    const removeAgain = await del(
      `/api/groups/${group.id}/expenses/${second.body.expense.id}`,
      asha.cookie,
    );
    expect(removeAgain.status).toBe(404);
    expect(removeAgain.body.error.code).toBe('expense_not_found');
  });

  it('hides expenses and balances from non-members and blocks changes', async () => {
    const { signUp, post, put, del, get, expensesRepository } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const group = await createGroupFor(post, asha.cookie);

    const created = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
      description: 'Dinner',
      amountPaise: 4000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id],
    });
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id;

    const validBody = {
      description: 'Changed by an outsider',
      amountPaise: 5000,
      expenseDate: '2026-12-25',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id],
    };

    const list = await get(`/api/groups/${group.id}/expenses`, ben.cookie);
    expect(list.status).toBe(404);
    expect(list.body.error.code).toBe('group_not_found');

    const balances = await get(`/api/groups/${group.id}/balances`, ben.cookie);
    expect(balances.status).toBe(404);
    expect(balances.body.error.code).toBe('group_not_found');

    const create = await post(`/api/groups/${group.id}/expenses`, ben.cookie).send(validBody);
    expect(create.status).toBe(404);
    expect(create.body.error.code).toBe('group_not_found');

    const update = await put(`/api/groups/${group.id}/expenses/${expenseId}`, ben.cookie).send(
      validBody,
    );
    expect(update.status).toBe(404);
    expect(update.body.error.code).toBe('group_not_found');

    const remove = await del(`/api/groups/${group.id}/expenses/${expenseId}`, ben.cookie);
    expect(remove.status).toBe(404);
    expect(remove.body.error.code).toBe('group_not_found');

    const unknownGroup = await get(`/api/groups/${randomUUID()}/expenses`, ben.cookie);
    expect(unknownGroup.status).toBe(404);
    expect(unknownGroup.body.error.code).toBe('group_not_found');

    const malformedGroup = await get('/api/groups/not-a-uuid/balances', ben.cookie);
    expect(malformedGroup.status).toBe(404);
    expect(malformedGroup.body.error.code).toBe('group_not_found');

    // Asha's expense is unchanged and Ben is still not a member.
    expect(expensesRepository.countExpenses()).toBe(1);
    const ashaList = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(ashaList.body.expenses).toEqual([created.body.expense]);
    const ashaBalances = await get(`/api/groups/${group.id}/balances`, asha.cookie);
    expect(ashaBalances.body.balances).toEqual([{ userId: asha.user.id, netPaise: 0 }]);
    expect((await get(`/api/groups/${group.id}`, ben.cookie)).status).toBe(404);
  });

  it('checks Origin on requests that change expenses', async () => {
    const { app, signUp, post, get, expensesRepository } = setup();
    const asha = await signUp('Asha Rao');
    const group = await createGroupFor(post, asha.cookie);
    const body = {
      description: 'Dinner',
      amountPaise: 4000,
      expenseDate: '2026-12-24',
      paidBy: asha.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id],
    };

    const evilCreate = await request(app)
      .post(`/api/groups/${group.id}/expenses`)
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie)
      .send(body);
    expect(evilCreate.status).toBe(403);
    expect(evilCreate.body.error.code).toBe('invalid_origin');
    expect(expensesRepository.countExpenses()).toBe(0);

    const created = await post(`/api/groups/${group.id}/expenses`, asha.cookie).send(body);
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id;

    const evilUpdate = await request(app)
      .put(`/api/groups/${group.id}/expenses/${expenseId}`)
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie)
      .send({ ...body, description: 'Changed' });
    expect(evilUpdate.status).toBe(403);
    expect(evilUpdate.body.error.code).toBe('invalid_origin');

    const evilDelete = await request(app)
      .delete(`/api/groups/${group.id}/expenses/${expenseId}`)
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie);
    expect(evilDelete.status).toBe(403);
    expect(evilDelete.body.error.code).toBe('invalid_origin');

    const list = await get(`/api/groups/${group.id}/expenses`, asha.cookie);
    expect(list.body.expenses).toEqual([created.body.expense]);
  });
});
