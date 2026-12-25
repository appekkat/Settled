import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { FakeAuthRepository } from './helpers/fake-auth-repository.js';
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
  const app = createApp({
    db: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    logErrors: false,
    auth: { repository: authRepository },
    groups: { repository: groupsRepository },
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

  function del(path: string, cookie: string) {
    return request(app)
      .delete(path)
      .set('Host', TEST_HOST)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', cookie);
  }

  function get(path: string, cookie?: string) {
    const req = request(app).get(path);
    return cookie ? req.set('Cookie', cookie) : req;
  }

  return { app, authRepository, groupsRepository, signUp, post, del, get };
}

async function createGroupFor(
  post: ReturnType<typeof setup>['post'],
  cookie: string,
  name = 'Goa Trip',
): Promise<{ id: string; name: string; memberCount: number; createdAt: string }> {
  const response = await post('/api/groups', cookie).send({ name });
  expect(response.status).toBe(201);
  return response.body.group;
}

async function createInviteFor(
  post: ReturnType<typeof setup>['post'],
  cookie: string,
  groupId: string,
): Promise<{
  id: string;
  token: string;
  path: string;
  createdAt: string;
  expiresAt: string;
}> {
  const response = await post(`/api/groups/${groupId}/invites`, cookie).send({});
  expect(response.status).toBe(201);
  return response.body.invite;
}

describe('Groups', () => {
  it('requires sign-in for every group and invite route', async () => {
    const { app, post } = setup();
    const groupId = randomUUID();
    const inviteId = randomUUID();
    const token = 'a'.repeat(43);

    const groups = await app;
    void groups;
    const requests = [
      await request(app).get('/api/groups'),
      await post('/api/groups').send({ name: 'Goa Trip' }),
      await request(app).get(`/api/groups/${groupId}`),
      await request(app).get(`/api/groups/${groupId}/invites`),
      await post(`/api/groups/${groupId}/invites`).send({}),
      await request(app)
        .delete(`/api/groups/${groupId}/invites/${inviteId}`)
        .set('Host', TEST_HOST)
        .set('Origin', TEST_ORIGIN),
      await request(app).get(`/api/invites/${token}`),
      await post(`/api/invites/${token}/accept`).send({}),
    ];

    for (const response of requests) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('unauthenticated');
    }
  });

  it('creates a group with the creator as its first member', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');

    const response = await post('/api/groups', asha.cookie).send({ name: '  Goa Trip  ' });

    expect(response.status).toBe(201);
    expect(response.body.group).toEqual({
      id: expect.any(String),
      name: 'Goa Trip',
      memberCount: 1,
      createdAt: expect.any(String),
    });

    const list = await get('/api/groups', asha.cookie);
    expect(list.status).toBe(200);
    expect(list.body.groups).toEqual([response.body.group]);

    const details = await get(`/api/groups/${response.body.group.id}`, asha.cookie);
    expect(details.status).toBe(200);
    expect(details.body.group.name).toBe('Goa Trip');
    expect(details.body.group.members).toEqual([
      {
        id: asha.user.id,
        name: 'Asha Rao',
        email: asha.user.email,
        joinedAt: expect.any(String),
      },
    ]);
  });

  it('validates the group name', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');

    for (const body of [{}, { name: '   ' }, { name: 'x'.repeat(81) }, { name: 42 }]) {
      const response = await post('/api/groups', asha.cookie).send(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
      expect(response.body.error.fields.name).toEqual(expect.any(String));
    }

    const list = await get('/api/groups', asha.cookie);
    expect(list.body.groups).toEqual([]);
  });

  it('lists only the groups of the signed-in member', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    await createGroupFor(post, asha.cookie);

    const ashaGroups = await get('/api/groups', asha.cookie);
    const benGroups = await get('/api/groups', ben.cookie);

    expect(ashaGroups.body.groups).toHaveLength(1);
    expect(benGroups.body.groups).toEqual([]);
  });

  it('hides a group from a signed-in person who is not a member', async () => {
    const { signUp, post, get, del, groupsRepository } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);

    const details = await get(`/api/groups/${group.id}`, ben.cookie);
    expect(details.status).toBe(404);
    expect(details.body.error.code).toBe('group_not_found');

    const listInvites = await get(`/api/groups/${group.id}/invites`, ben.cookie);
    expect(listInvites.status).toBe(404);
    expect(listInvites.body.error.code).toBe('group_not_found');

    const createInvite = await post(`/api/groups/${group.id}/invites`, ben.cookie).send({});
    expect(createInvite.status).toBe(404);
    expect(createInvite.body.error.code).toBe('group_not_found');

    const revoke = await del(`/api/groups/${group.id}/invites/${invite.id}`, ben.cookie);
    expect(revoke.status).toBe(404);
    expect(revoke.body.error.code).toBe('group_not_found');

    // The invite is still active, and Ben is still not a member.
    const active = await get(`/api/groups/${group.id}/invites`, asha.cookie);
    expect(active.body.invites).toHaveLength(1);
    expect((await get(`/api/groups/${group.id}`, ben.cookie)).status).toBe(404);
    expect(groupsRepository.storedInviteHash(invite.id)).toEqual(expect.any(String));
  });

  it('returns 404 for unknown or malformed group ids', async () => {
    const { signUp, get } = setup();
    const asha = await signUp('Asha Rao');

    const unknown = await get(`/api/groups/${randomUUID()}`, asha.cookie);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('group_not_found');

    const malformed = await get('/api/groups/not-a-uuid', asha.cookie);
    expect(malformed.status).toBe(404);
    expect(malformed.body.error.code).toBe('group_not_found');
  });

  it('checks Origin on requests that change group data', async () => {
    const { app, signUp, post, get, del } = setup();
    const asha = await signUp('Asha Rao');

    const evilCreate = await request(app)
      .post('/api/groups')
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie)
      .send({ name: 'Evil Group' });
    expect(evilCreate.status).toBe(403);
    expect(evilCreate.body.error.code).toBe('invalid_origin');

    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);

    const evilRevoke = await request(app)
      .delete(`/api/groups/${group.id}/invites/${invite.id}`)
      .set('Host', TEST_HOST)
      .set('Origin', 'https://evil.example')
      .set('Cookie', asha.cookie);
    expect(evilRevoke.status).toBe(403);
    expect(evilRevoke.body.error.code).toBe('invalid_origin');

    const list = await get('/api/groups', asha.cookie);
    expect(list.body.groups).toHaveLength(1);
    const active = await get(`/api/groups/${group.id}/invites`, asha.cookie);
    expect(active.body.invites).toHaveLength(1);
    void del;
  });
});

describe('Invite links', () => {
  it('creates a reusable invite link that expires in 7 days and stores only its hash', async () => {
    const { signUp, post, get, groupsRepository } = setup();
    const asha = await signUp('Asha Rao');
    const group = await createGroupFor(post, asha.cookie);

    const invite = await createInviteFor(post, asha.cookie, group.id);

    expect(invite.id).toEqual(expect.any(String));
    expect(invite.token.length).toBeGreaterThanOrEqual(32);
    expect(invite.path).toBe(`/join/${invite.token}`);
    const lifetimeMs = new Date(invite.expiresAt).getTime() - new Date(invite.createdAt).getTime();
    expect(Math.abs(lifetimeMs - 7 * 24 * 60 * 60 * 1000)).toBeLessThan(10_000);

    const storedHash = groupsRepository.storedInviteHash(invite.id);
    expect(storedHash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedHash).not.toBe(invite.token);

    const active = await get(`/api/groups/${group.id}/invites`, asha.cookie);
    expect(active.status).toBe(200);
    expect(active.body.invites).toEqual([
      { id: invite.id, createdAt: invite.createdAt, expiresAt: invite.expiresAt },
    ]);
    expect(JSON.stringify(active.body)).not.toContain(invite.token);
    expect(JSON.stringify(active.body)).not.toContain(storedHash);
  });

  it('shows only the group name in the invite preview', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);

    const preview = await get(`/api/invites/${invite.token}`, ben.cookie);

    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ invite: { groupName: 'Goa Trip' } });
    expect(JSON.stringify(preview.body)).not.toContain(asha.user.email);
    expect(JSON.stringify(preview.body)).not.toContain(group.id);
  });

  it('lets one link add several new members until it expires or is revoked', async () => {
    const { signUp, post, get } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);

    const benPreview = await get(`/api/invites/${invite.token}`, ben.cookie);
    expect(benPreview.status).toBe(200);

    const benJoins = await post(`/api/invites/${invite.token}/accept`, ben.cookie).send({});
    expect(benJoins.status).toBe(200);
    expect(benJoins.body).toEqual({
      group: { id: group.id, name: 'Goa Trip' },
      added: true,
    });

    const benJoinsAgain = await post(`/api/invites/${invite.token}/accept`, ben.cookie).send({});
    expect(benJoinsAgain.status).toBe(200);
    expect(benJoinsAgain.body).toEqual({
      group: { id: group.id, name: 'Goa Trip' },
      added: false,
    });

    const chitraJoins = await post(`/api/invites/${invite.token}/accept`, chitra.cookie).send({});
    expect(chitraJoins.status).toBe(200);
    expect(chitraJoins.body.added).toBe(true);

    const details = await get(`/api/groups/${group.id}`, asha.cookie);
    expect(details.body.group.members.map((member: { id: string }) => member.id)).toEqual([
      asha.user.id,
      ben.user.id,
      chitra.user.id,
    ]);

    const benGroups = await get('/api/groups', ben.cookie);
    expect(benGroups.body.groups).toEqual([
      { id: group.id, name: 'Goa Trip', memberCount: 3, createdAt: group.createdAt },
    ]);

    // Any member has equal rights.
    const benView = await get(`/api/groups/${group.id}`, ben.cookie);
    expect(benView.status).toBe(200);
    const benInvites = await get(`/api/groups/${group.id}/invites`, ben.cookie);
    expect(benInvites.body.invites).toHaveLength(1);
    const chitraInvite = await createInviteFor(post, chitra.cookie, group.id);
    expect(chitraInvite.token).toEqual(expect.any(String));
  });

  it('lets any member see and revoke active invite links', async () => {
    const { signUp, post, get, del } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const chitra = await signUp('Chitra Nair');
    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);
    await post(`/api/invites/${invite.token}/accept`, ben.cookie).send({});

    const before = await get(`/api/groups/${group.id}/invites`, ben.cookie);
    expect(before.body.invites.map((item: { id: string }) => item.id)).toEqual([invite.id]);

    const revoke = await del(`/api/groups/${group.id}/invites/${invite.id}`, ben.cookie);
    expect(revoke.status).toBe(204);

    const after = await get(`/api/groups/${group.id}/invites`, asha.cookie);
    expect(after.body.invites).toEqual([]);

    const preview = await get(`/api/invites/${invite.token}`, chitra.cookie);
    expect(preview.status).toBe(404);
    expect(preview.body.error.code).toBe('invite_invalid');

    const accept = await post(`/api/invites/${invite.token}/accept`, chitra.cookie).send({});
    expect(accept.status).toBe(404);
    expect(accept.body.error.code).toBe('invite_invalid');
    expect((await get(`/api/groups/${group.id}`, chitra.cookie)).status).toBe(404);

    const revokeAgain = await del(`/api/groups/${group.id}/invites/${invite.id}`, asha.cookie);
    expect(revokeAgain.status).toBe(404);
    expect(revokeAgain.body.error.code).toBe('invite_not_found');

    const revokeUnknown = await del(
      `/api/groups/${group.id}/invites/${randomUUID()}`,
      asha.cookie,
    );
    expect(revokeUnknown.status).toBe(404);
    expect(revokeUnknown.body.error.code).toBe('invite_not_found');

    const revokeMalformed = await del(`/api/groups/${group.id}/invites/not-a-uuid`, asha.cookie);
    expect(revokeMalformed.status).toBe(404);
    expect(revokeMalformed.body.error.code).toBe('invite_not_found');
  });

  it('rejects an expired invite link and hides it from the active list', async () => {
    const { signUp, post, get, del, groupsRepository } = setup();
    const asha = await signUp('Asha Rao');
    const ben = await signUp('Ben Dsouza');
    const group = await createGroupFor(post, asha.cookie);
    const invite = await createInviteFor(post, asha.cookie, group.id);
    groupsRepository.expireInvite(invite.id);

    const active = await get(`/api/groups/${group.id}/invites`, asha.cookie);
    expect(active.body.invites).toEqual([]);

    const preview = await get(`/api/invites/${invite.token}`, ben.cookie);
    expect(preview.status).toBe(404);
    expect(preview.body.error.code).toBe('invite_invalid');

    const accept = await post(`/api/invites/${invite.token}/accept`, ben.cookie).send({});
    expect(accept.status).toBe(404);
    expect(accept.body.error.code).toBe('invite_invalid');
    expect((await get(`/api/groups/${group.id}`, ben.cookie)).status).toBe(404);

    const revoke = await del(`/api/groups/${group.id}/invites/${invite.id}`, asha.cookie);
    expect(revoke.status).toBe(404);
    expect(revoke.body.error.code).toBe('invite_not_found');

    // A new link for the same group still works.
    const second = await createInviteFor(post, asha.cookie, group.id);
    const secondPreview = await get(`/api/invites/${second.token}`, ben.cookie);
    expect(secondPreview.status).toBe(200);
    const secondAccept = await post(`/api/invites/${second.token}/accept`, ben.cookie).send({});
    expect(secondAccept.status).toBe(200);
    expect(secondAccept.body.added).toBe(true);
  });

  it('gives the same error for an unknown invite token', async () => {
    const { signUp, get, post } = setup();
    const ben = await signUp('Ben Dsouza');
    const token = 'z'.repeat(43);

    const preview = await get(`/api/invites/${token}`, ben.cookie);
    expect(preview.status).toBe(404);
    expect(preview.body.error.code).toBe('invite_invalid');

    const accept = await post(`/api/invites/${token}/accept`, ben.cookie).send({});
    expect(accept.status).toBe(404);
    expect(accept.body.error.code).toBe('invite_invalid');
  });
});
