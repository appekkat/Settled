import { Router, type Request, type Response } from 'express';
import { requireUser } from '../auth/current-user.js';
import type { AuthRepository } from '../auth/repository.js';
import type { GroupsRepository } from '../groups/repository.js';
import type { LiveHub } from '../live/hub.js';
import { validateUpiInput } from './validation.js';

export interface UpiRouterOptions {
  authRepository: AuthRepository;
  groupsRepository: GroupsRepository;
  live?: LiveHub;
}

/**
 * The signed-in user's own UPI ID. There is no route to read another user's
 * UPI ID. Group members see it only through the settle-up list for a group
 * they both belong to.
 */
export function createUpiRouter(options: UpiRouterOptions) {
  const { authRepository, groupsRepository, live } = options;
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, authRepository);
    if (!user) return;

    const upiId = await authRepository.findUpiId(user.id);
    res.status(200).json({ upiId });
  });

  router.put('/', async (req: Request, res: Response) => {
    const user = await requireUser(req, res, authRepository);
    if (!user) return;

    const parsed = validateUpiInput(req.body);
    if (!parsed.ok) {
      res.status(400).json({
        error: {
          code: 'validation_error',
          message: 'Check the form and try again.',
          fields: parsed.fields,
        },
      });
      return;
    }

    await authRepository.updateUpiId(user.id, parsed.value.upiId);

    if (live) {
      // A UPI ID can appear on settle-up lines in every group the user is in.
      const groups = await groupsRepository.listGroupsForUser(user.id);
      for (const group of groups) {
        live.publish(group.id, {
          entity: 'upi',
          action: 'updated',
          actorId: user.id,
        });
      }
    }

    res.status(200).json({ upiId: parsed.value.upiId });
  });

  return router;
}
