import { Router, type Request, type Response } from 'express';
import { requireUser } from '../auth/current-user.js';
import type { AuthRepository } from '../auth/repository.js';
import { isUuid } from '../ids.js';
import type { LiveHub } from '../live/hub.js';
import { createRandomToken, sha256Hex } from '../tokens.js';
import { param, requireGroupMembership, sendValidationError } from './access.js';
import { INVITE_TTL_MS, type GroupsRepository } from './repository.js';
import { validateGroupName } from './validation.js';

export interface GroupsRouterOptions {
  repository: GroupsRepository;
  authRepository: AuthRepository;
  live?: LiveHub;
}

function sendInviteInvalid(res: Response): void {
  res.status(404).json({
    error: { code: 'invite_invalid', message: 'This invite link is not valid any more.' },
  });
}

function sendInviteNotFound(res: Response): void {
  res.status(404).json({
    error: { code: 'invite_not_found', message: 'Invite link not found.' },
  });
}

function validInviteToken(req: Request): string {
  const token = param(req, 'token');
  return token.length > 0 && token.length <= 200 ? token : '';
}

export function createGroupsRouter(options: GroupsRouterOptions) {
  const { repository, live } = options;
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, options.authRepository);
    if (!user) return;

    const groups = await repository.listGroupsForUser(user.id);
    res.status(200).json({ groups });
  });

  router.post('/', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, options.authRepository);
    if (!user) return;

    const parsed = validateGroupName(req.body);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const group = await repository.createGroup({
      name: parsed.value.name,
      userId: user.id,
    });
    res.status(201).json({ group });
  });

  router.get('/:groupId', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, options);
    if (!access) return;

    res.status(200).json({ group: access.group });
  });

  router.get('/:groupId/invites', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, options);
    if (!access) return;

    const invites = await repository.listActiveInvites(access.group.id);
    res.status(200).json({ invites });
  });

  router.post('/:groupId/invites', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, options);
    if (!access) return;

    const token = createRandomToken();
    const invite = await repository.createInvite({
      groupId: access.group.id,
      createdBy: access.user.id,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    });
    live?.publish(access.group.id, {
      entity: 'invite',
      action: 'created',
      actorId: access.user.id,
    });

    res.status(201).json({
      invite: {
        id: invite.id,
        createdAt: invite.createdAt,
        expiresAt: invite.expiresAt,
        token,
        path: `/join/${token}`,
      },
    });
  });

  router.delete('/:groupId/invites/:inviteId', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, options);
    if (!access) return;

    const inviteId = param(req, 'inviteId');
    if (!isUuid(inviteId)) {
      sendInviteNotFound(res);
      return;
    }

    const revoked = await repository.revokeInvite(access.group.id, inviteId);
    if (!revoked) {
      sendInviteNotFound(res);
      return;
    }
    live?.publish(access.group.id, {
      entity: 'invite',
      action: 'revoked',
      actorId: access.user.id,
    });

    res.status(204).end();
  });

  return router;
}

export function createInvitesRouter(options: GroupsRouterOptions) {
  const { repository, live } = options;
  const router = Router();

  router.get('/:token', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, options.authRepository);
    if (!user) return;

    const token = validInviteToken(req);
    const preview = token
      ? await repository.findInviteByTokenHash(sha256Hex(token), user.id)
      : null;
    if (!preview) {
      sendInviteInvalid(res);
      return;
    }

    // Only the group name is shown before the person accepts the invite.
    res.status(200).json({ invite: { groupName: preview.groupName } });
  });

  router.post('/:token/accept', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, options.authRepository);
    if (!user) return;

    const token = validInviteToken(req);
    const accepted = token ? await repository.acceptInvite(sha256Hex(token), user.id) : null;
    if (!accepted) {
      sendInviteInvalid(res);
      return;
    }

    if (accepted.added) {
      live?.publish(accepted.group.id, {
        entity: 'member',
        action: 'created',
        actorId: user.id,
      });
    }
    res.status(200).json({ group: accepted.group, added: accepted.added });
  });

  return router;
}
