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
import type { ExpensesRepository } from './repository.js';
import { splitEqually, type SplitShare } from './split.js';
import { validateExpenseInput, type ExpenseInput } from './validation.js';

export interface ExpensesRouterOptions {
  repository: ExpensesRepository;
  groupsRepository: GroupsRepository;
  authRepository: AuthRepository;
}

function sendExpenseNotFound(res: Response): void {
  res.status(404).json({
    error: { code: 'expense_not_found', message: 'Expense not found.' },
  });
}

/**
 * Turns validated input into split rows. People are kept in group join order,
 * so leftover paise from an equal split go to the first members who joined.
 */
function buildEqualSplits(input: ExpenseInput, memberIds: string[]): SplitShare[] {
  const selected = new Set(input.participantIds);
  const ordered = memberIds.filter((id) => selected.has(id));
  return splitEqually(input.amountPaise, ordered);
}

export function createExpensesRouter(options: ExpensesRouterOptions) {
  const { repository } = options;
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

    const expense = await repository.createExpense({
      groupId: access.group.id,
      description: parsed.value.description,
      amountPaise: parsed.value.amountPaise,
      expenseDate: parsed.value.expenseDate,
      splitMethod: parsed.value.splitMethod,
      paidBy: parsed.value.paidBy,
      createdBy: access.user.id,
      splits: buildEqualSplits(parsed.value, memberIds),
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

    const expense = await repository.updateExpense({
      expenseId,
      groupId: access.group.id,
      description: parsed.value.description,
      amountPaise: parsed.value.amountPaise,
      expenseDate: parsed.value.expenseDate,
      splitMethod: parsed.value.splitMethod,
      paidBy: parsed.value.paidBy,
      splits: buildEqualSplits(parsed.value, memberIds),
    });
    if (!expense) {
      sendExpenseNotFound(res);
      return;
    }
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
