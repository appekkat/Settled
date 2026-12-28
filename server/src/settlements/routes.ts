import { Router, type Request, type Response } from 'express';
import type { AuthRepository } from '../auth/repository.js';
import {
  requireGroupMembership,
  sendValidationError,
  type MembershipOptions,
} from '../groups/access.js';
import type { GroupsRepository } from '../groups/repository.js';
import type { ExpensesRepository } from '../expenses/repository.js';
import type { LiveHub } from '../live/hub.js';
import { simplifyDebts } from './settle-up.js';
import { validatePaymentInput, validateSettlementConfirm } from './validation.js';

export interface SettlementsRouterOptions {
  repository: ExpensesRepository;
  groupsRepository: GroupsRepository;
  authRepository: AuthRepository;
  live?: LiveHub;
}

export function createSettlementsRouter(options: SettlementsRouterOptions) {
  const { repository, authRepository, live } = options;
  const membership: MembershipOptions = {
    repository: options.groupsRepository,
    authRepository,
  };
  const router = Router();

  router.get('/:groupId/settle-up', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const balances = await repository.getGroupBalances(access.group.id);
    const transfers = simplifyDebts(balances);
    // The receiver's UPI ID is shown only here, to members of this group.
    const receiverIds = transfers.map((transfer) => transfer.toUserId);
    const upiIds = await authRepository.findUpiIds(receiverIds);
    res.status(200).json({
      transfers: transfers.map((transfer) => ({
        ...transfer,
        toUpiId: upiIds.get(transfer.toUserId) ?? null,
      })),
    });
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
    live?.publish(access.group.id, {
      entity: 'payment',
      action: 'created',
      paymentId: payment.id,
      actorId: access.user.id,
    });
    res.status(201).json({ payment });
  });

  /**
   * The receiver confirms a settle-up line ("Got it"). The server records the
   * payment only when the line is still owed to this user for the same amount.
   * The payment is not checked with a bank and is never marked as verified.
   */
  router.post('/:groupId/settle-up/confirm', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const memberIds = access.group.members.map((member) => member.id);
    const parsed = validateSettlementConfirm(req.body, memberIds, access.user.id);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const result = await repository.confirmSettlement({
      groupId: access.group.id,
      fromUserId: parsed.value.fromUserId,
      toUserId: access.user.id,
      amountPaise: parsed.value.amountPaise,
      recordedBy: access.user.id,
    });

    if (!result.ok) {
      const message =
        result.reason === 'amount_changed'
          ? 'The amount for this line changed. Check the new amount and try again.'
          : 'This payment was already recorded, or the amounts changed. The list has been refreshed.';
      res.status(409).json({
        error: {
          code:
            result.reason === 'amount_changed'
              ? 'settlement_amount_changed'
              : 'settlement_not_pending',
          message,
        },
      });
      return;
    }

    live?.publish(access.group.id, {
      entity: 'payment',
      action: 'created',
      paymentId: result.payment.id,
      actorId: access.user.id,
    });
    res.status(201).json({ payment: result.payment });
  });

  return router;
}
