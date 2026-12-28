import { Router, type Request, type Response } from 'express';
import type { AuthRepository } from '../auth/repository.js';
import {
  param,
  requireGroupMembership,
  sendValidationError,
  type MembershipOptions,
} from '../groups/access.js';
import type { GroupsRepository } from '../groups/repository.js';
import { isUuid } from '../ids.js';
import type { LiveHub } from '../live/hub.js';
import type { FieldErrors } from '../validation.js';
import type { ExpensesRepository } from './repository.js';
import { splitByPercent, splitEqually, splitExact, type SplitShare } from './split.js';
import { validateExpenseInput, type ExpenseInput } from './validation.js';

export interface ExpensesRouterOptions {
  repository: ExpensesRepository;
  groupsRepository: GroupsRepository;
  authRepository: AuthRepository;
  live?: LiveHub;
}

function sendExpenseNotFound(res: Response): void {
  res.status(404).json({
    error: { code: 'expense_not_found', message: 'Expense not found.' },
  });
}

/**
 * Turn validated input into split rows. People are kept in group join order,
 * so leftover paise go to the first members who joined.
 */
function buildSplits(
  input: ExpenseInput,
  memberIds: string[],
): { ok: true; splits: SplitShare[] } | { ok: false; fields: FieldErrors } {
  if (input.splitMethod === 'equal') {
    const selected = new Set(input.participantIds);
    const ordered = memberIds.filter((id) => selected.has(id));
    return { ok: true, splits: splitEqually(input.amountPaise, ordered) };
  }

  if (input.splitMethod === 'exact') {
    const shareByUser = new Map(input.shares.map((share) => [share.userId, share.sharePaise]));
    const ordered = memberIds
      .filter((id) => shareByUser.has(id))
      .map((id) => ({ userId: id, sharePaise: shareByUser.get(id) ?? 0 }));
    return { ok: true, splits: splitExact(ordered) };
  }

  const percentByUser = new Map(input.percents.map((entry) => [entry.userId, entry.percentBp]));
  const ordered = memberIds
    .filter((id) => percentByUser.has(id))
    .map((id) => ({ userId: id, percentBp: percentByUser.get(id) ?? 0 }));
  const splits = splitByPercent(input.amountPaise, ordered);
  if (splits.some((split) => split.sharePaise < 1)) {
    return { ok: false, fields: { splits: "Each person's share must be at least 1 paise." } };
  }
  return { ok: true, splits };
}

export function createExpensesRouter(options: ExpensesRouterOptions) {
  const { repository, live } = options;
  const membership: MembershipOptions = {
    repository: options.groupsRepository,
    authRepository: options.authRepository,
  };
  const router = Router();

  router.get('/:groupId/expenses', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const expenses = await repository.listExpensesForGroup(access.group.id);
    res.status(200).json({ expenses });
  });

  router.post('/:groupId/expenses', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const memberIds = access.group.members.map((member) => member.id);
    const parsed = validateExpenseInput(req.body, memberIds);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const splitResult = buildSplits(parsed.value, memberIds);
    if (!splitResult.ok) {
      sendValidationError(res, splitResult.fields);
      return;
    }

    const expense = await repository.createExpense({
      groupId: access.group.id,
      description: parsed.value.description,
      amountPaise: parsed.value.amountPaise,
      expenseDate: parsed.value.expenseDate,
      splitMethod: parsed.value.splitMethod,
      paidBy: parsed.value.paidBy,
      createdBy: access.user.id,
      splits: splitResult.splits,
    });
    live?.publish(access.group.id, {
      entity: 'expense',
      action: 'created',
      expenseId: expense.id,
      actorId: access.user.id,
    });
    res.status(201).json({ expense });
  });

  router.put('/:groupId/expenses/:expenseId', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const expenseId = param(req, 'expenseId');
    if (!isUuid(expenseId)) {
      sendExpenseNotFound(res);
      return;
    }

    const memberIds = access.group.members.map((member) => member.id);
    const parsed = validateExpenseInput(req.body, memberIds);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const splitResult = buildSplits(parsed.value, memberIds);
    if (!splitResult.ok) {
      sendValidationError(res, splitResult.fields);
      return;
    }

    const expense = await repository.updateExpense({
      expenseId,
      groupId: access.group.id,
      description: parsed.value.description,
      amountPaise: parsed.value.amountPaise,
      expenseDate: parsed.value.expenseDate,
      splitMethod: parsed.value.splitMethod,
      paidBy: parsed.value.paidBy,
      splits: splitResult.splits,
    });
    if (!expense) {
      sendExpenseNotFound(res);
      return;
    }
    live?.publish(access.group.id, {
      entity: 'expense',
      action: 'updated',
      expenseId: expense.id,
      actorId: access.user.id,
    });
    res.status(200).json({ expense });
  });

  router.delete('/:groupId/expenses/:expenseId', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const expenseId = param(req, 'expenseId');
    if (!isUuid(expenseId)) {
      sendExpenseNotFound(res);
      return;
    }

    const deleted = await repository.deleteExpense(access.group.id, expenseId);
    if (!deleted) {
      sendExpenseNotFound(res);
      return;
    }
    live?.publish(access.group.id, {
      entity: 'expense',
      action: 'deleted',
      expenseId,
      actorId: access.user.id,
    });
    res.status(204).end();
  });

  router.get('/:groupId/balances', async (req: Request, res: Response) => {
    const access = await requireGroupMembership(req, res, membership);
    if (!access) return;

    const balances = await repository.getGroupBalances(access.group.id);
    res.status(200).json({ balances });
  });

  return router;
}
