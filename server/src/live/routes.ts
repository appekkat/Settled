import { Router, type Request, type Response } from 'express';
import { SESSION_COOKIE_NAME, hashSessionToken, readCookie } from '../auth/sessions.js';
import type { AuthRepository } from '../auth/repository.js';
import { requireGroupMembership } from '../groups/access.js';
import type { GroupsRepository } from '../groups/repository.js';
import type { LiveHub } from './hub.js';

export interface LiveRouterOptions {
  repository: GroupsRepository;
  authRepository: AuthRepository;
  hub: LiveHub;
}

/**
 * One authenticated Server-Sent Events stream per group. Only current members
 * can connect. A signed-in non-member gets 404, like the other group routes.
 */
export function createLiveRouter(options: LiveRouterOptions) {
  const { repository, authRepository, hub } = options;
  const router = Router();

  router.get('/:groupId/events', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, { repository, authRepository });
    if (!access) return;

    const token = readCookie(req, SESSION_COOKIE_NAME);
    const tokenHash = token ? hashSessionToken(token) : '';
    const session = tokenHash ? await authRepository.findSessionByTokenHash(tokenHash) : null;
    if (!session) {
      res.status(401).json({
        error: { code: 'unauthenticated', message: 'Sign in to continue.' },
      });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    // A long-lived stream has no request body to time out.
    res.setTimeout?.(0);

    hub.subscribe({
      groupId: access.group.id,
      sessionTokenHash: tokenHash,
      expiresAt: session.expiresAt,
      res,
    });
  });

  return router;
}
