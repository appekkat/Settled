import { Router, type Request, type Response } from 'express';
import type { AuthRepository } from '../auth/repository.js';
import {
  requireGroupMembership,
  sendValidationError,
  type MembershipOptions,
} from '../groups/access.js';
import type { GroupsRepository } from '../groups/repository.js';
import type { ExpensesRepository } from '../expenses/repository.js';
import { simplifyDebts } from './settle-up.js';
import { validatePaymentInput } from './validation.js';

export interface SettlementsRouterOptions {
  repository: ExpensesRepository;
  groupsRepository: GroupsRepository;
  authRepository: AuthRepository;
}

export function createSettlementsRouter(options: SettlementsRouterOptions) {
  const { repository } = options;
  const membership: MembershipOptions = {
    repository: options.groupsRepository,
    authRepository: options.authRepository,
  };
  const router = Router();

  router.get('/:groupId/settle-up', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const balances = await repository.getGroupBalances(access.group.id);
    res.status(200).json({ transfers: simplifyDebts(balances) });
  });

  router.get('/:groupId/payments', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const payments = await repository.listPaymentsForGroup(access.group.id);
    res.status(200).json({ payments });
  });

  router.post('/:groupId/payments', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const memberIds = access.group.members.map((member) => member.id);
    const parsed = validatePaymentInput(req.body, memberIds);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const payment = await repository.createPayment({
      groupId: access.group.id,
      fromUserId: parsed.value.fromUserId,
      toUserId: parsed.value.toUserId,
      amountPaise: parsed.value.amountPaise,
      recordedBy: access.user.id,
    });
    res.status(201).json({ payment });
  });

  return router;
}
