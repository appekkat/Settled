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

  function put(path: string, cookie?: string) {
    const req = request(app).put(path).set('Host', TEST_HOST).set('Origin', TEST_ORIGIN);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function get(path: string, cookie?: string) {
    const req = request(app).get(path);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  return { app, authRepository, signUp, post, put, get };
}

async function setupGroupWithThreeMembers() {
  const app = setup();
  const asha = await app.signUp('Asha Rao');
  const ben = await app.signUp('Ben Dsouza');
  const chitra = await app.signUp('Chitra Nair');
  const dave = await app.signUp('Dave Pinto');

  const created = await app.post('/api/groups', asha.cookie).send({ name: 'Goa Trip' });
  expect(created.status).toBe(201);
  const group = created.body.group as { id: string; name: string };

  for (const member of [ben, chitra]) {
    const invite = await app.post(`/api/groups/${group.id}/invites`, asha.cookie).send({});
    expect(invite.status).toBe(201);
    const accept = await app
      .post(`/api/invites/${invite.body.invite.token}/accept`, member.cookie)
      .send({});
    expect(accept.status).toBe(200);
  }

  // Asha pays 90 rupees for three people: Ben and Chitra each owe Asha 30.
  const expense = await app.post(`/api/groups/${group.id}/expenses`, asha.cookie).send({
    description: 'Beach lunch',
    amountPaise: 9000,
    expenseDate: '2026-12-24',
    paidBy: asha.user.id,
    splitMethod: 'equal',
    participantIds: [asha.user.id, ben.user.id, chitra.user.id],
  });
  expect(expense.status).toBe(201);

  return { ...app, asha, ben, chitra, dave, group };
}

describe('UPI IDs', () => {
  it('requires sign-in for the own-UPI routes', async () => {
    const { get, put } = setup();
    const read = await get('/api/me/upi');
    expect(read.status).toBe(401);
    expect(read.body.error.code).toBe('unauthenticated');

    const write = await put('/api/me/upi').send({ upiId: 'asha@okaxis' });
    expect(write.status).toBe(401);
    expect(write.body.error.code).toBe('unauthenticated');
  });

  it('adds, edits and removes the signed-in user own UPI ID', async () => {
    const { signUp, get, put } = setup();
    const asha = await signUp('Asha Rao');

    const empty = await get('/api/me/upi', asha.cookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ upiId: null });

    const added = await put('/api/me/upi', asha.cookie).send({
      upiId: '  Asha.Rao@OKAXIS  ',
    });
    expect(added.status).toBe(200);
    expect(added.body).toEqual({ upiId: 'asha.rao@okaxis' });

    const read = await get('/api/me/upi', asha.cookie);
    expect(read.body).toEqual({ upiId: 'asha.rao@okaxis' });

    const edited = await put('/api/me/upi', asha.cookie).send({ upiId: 'asha.rao@ybl' });
    expect(edited.status).toBe(200);
    expect(edited.body).toEqual({ upiId: 'asha.rao@ybl' });

    const removed = await put('/api/me/upi', asha.cookie).send({ upiId: null });
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ upiId: null });

    const afterRemove = await get('/api/me/upi', asha.cookie);
    expect(afterRemove.body).toEqual({ upiId: null });
  });

  it('rejects bad UPI IDs and keeps the old value', async () => {
    const { signUp, get, put } = setup();
    const asha = await signUp('Asha Rao');
    await put('/api/me/upi', asha.cookie).send({ upiId: 'asha@okaxis' });

    const tooLongLocal = `${'a'.repeat(65)}@axis`;
    const tooLongHandle = `asha@${'b'.repeat(65)}`;
    const cases: unknown[] = [
      undefined,
      {},
      { upiId: '' },
      { upiId: '   ' },
      { upiId: 123 },
      { upiId: 'asha' },
      { upiId: '@axis' },
      { upiId: 'asha@' },
      { upiId: 'a@axis' },
      { upiId: 'asha@@axis' },
      { upiId: 'asha@1bank' },
      { upiId: 'asha rao@axis' },
      { upiId: 'asha@axis!' },
      { upiId: 'asha@bank.com' },
      { upiId: tooLongLocal },
      { upiId: tooLongHandle },
    ];

    for (const body of cases) {
      const response = await put('/api/me/upi', asha.cookie).send(body as object);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(typeof response.body.error.fields.upiId).toBe('string');
    }

    const read = await get('/api/me/upi', asha.cookie);
    expect(read.body).toEqual({ upiId: 'asha@okaxis' });
  });

  it('shows a receiver UPI ID on settle-up only to group members', async () => {
    const { get, post, put, asha, ben, chitra, dave, group } =
      await setupGroupWithThreeMembers();

    const saved = await put('/api/me/upi', asha.cookie).send({ upiId: 'asha@okaxis' });
    expect(saved.status).toBe(200);

    // Members see Asha's UPI ID on the two lines owed to her.
    for (const member of [asha, ben, chitra]) {
      const settle = await get(`/api/groups/${group.id}/settle-up`, member.cookie);
      expect(settle.status).toBe(200);
      expect(settle.body.transfers).toEqual([
        {
          fromUserId: ben.user.id,
          toUserId: asha.user.id,
          amountPaise: 3000,
          toUpiId: 'asha@okaxis',
        },
        {
          fromUserId: chitra.user.id,
          toUserId: asha.user.id,
          amountPaise: 3000,
          toUpiId: 'asha@okaxis',
        },
      ]);
    }

    // Dave is not in the group, so he cannot see the group or its UPI IDs.
    const outsider = await get(`/api/groups/${group.id}/settle-up`, dave.cookie);
    expect(outsider.status).toBe(404);
    expect(outsider.body.error.code).toBe('group_not_found');
    expect(JSON.stringify(outsider.body)).not.toContain('asha@okaxis');

    // Dave can only read his own UPI ID, which is empty.
    const own = await get('/api/me/upi', dave.cookie);
    expect(own.body).toEqual({ upiId: null });

    // Removing the UPI ID clears it from the settle-up lines.
    await put('/api/me/upi', asha.cookie).send({ upiId: null });
    const cleared = await get(`/api/groups/${group.id}/settle-up`, ben.cookie);
    expect(cleared.body.transfers).toEqual([
      {
        fromUserId: ben.user.id,
        toUserId: asha.user.id,
        amountPaise: 3000,
        toUpiId: null,
      },
      {
        fromUserId: chitra.user.id,
        toUserId: asha.user.id,
        amountPaise: 3000,
        toUpiId: null,
      },
    ]);

    // When Ben pays 90 rupees for Asha alone, Asha ends up owing him and sees his ID.
    await put('/api/me/upi', ben.cookie).send({ upiId: 'ben@ybl' });
    const extra = await post(`/api/groups/${group.id}/expenses`, ben.cookie).send({
      description: 'Cab for Asha',
      amountPaise: 9000,
      expenseDate: '2026-12-24',
      paidBy: ben.user.id,
      splitMethod: 'equal',
      participantIds: [asha.user.id],
    });
    expect(extra.status).toBe(201);
    const reversed = await get(`/api/groups/${group.id}/settle-up`, asha.cookie);
    expect(reversed.status).toBe(200);
    expect(reversed.body.transfers).toEqual([
      {
        fromUserId: asha.user.id,
        toUserId: ben.user.id,
        amountPaise: 3000,
        toUpiId: 'ben@ybl',
      },
      {
        fromUserId: chitra.user.id,
        toUserId: ben.user.id,
        amountPaise: 3000,
        toUpiId: 'ben@ybl',
      },
    ]);
  });
});
