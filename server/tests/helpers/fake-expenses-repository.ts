import { randomUUID } from 'node:crypto';
import type {
  CreateExpenseInput,
  Expense,
  ExpenseSplit,
  ExpensesRepository,
  MemberBalance,
  UpdateExpenseInput,
} from '../../src/expenses/repository.js';
import type { FakeGroupsRepository } from './fake-groups-repository.js';

interface ExpenseRecord {
  id: string;
  groupId: string;
  description: string;
  amountPaise: number;
  expenseDate: string;
  splitMethod: Expense['splitMethod'];
  paidBy: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  splits: ExpenseSplit[];
}

/** In-memory repository with the same rules as the PostgreSQL one. */
export class FakeExpensesRepository implements ExpensesRepository {
  private readonly expenses = new Map<string, ExpenseRecord>();

  constructor(private readonly groups: FakeGroupsRepository) {}

  async listExpensesForGroup(groupId: string): Promise<Expense[]> {
    return [...this.expenses.values()]
      .filter((expense) => expense.groupId === groupId)
      .sort(
        (a, b) =>
          b.expenseDate.localeCompare(a.expenseDate) ||
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      )
      .map((expense) => this.copy(expense));
  }

  async createExpense(input: CreateExpenseInput): Promise<Expense> {
    const now = new Date();
    const record: ExpenseRecord = {
      id: randomUUID(),
      groupId: input.groupId,
      description: input.description,
      amountPaise: input.amountPaise,
      expenseDate: input.expenseDate,
      splitMethod: input.splitMethod,
      paidBy: input.paidBy,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
      splits: input.splits.map((share) => ({ ...share })),
    };
    this.expenses.set(record.id, record);
    return this.copy(record);
  }

  async updateExpense(input: UpdateExpenseInput): Promise<Expense | null> {
    const record = this.expenses.get(input.expenseId);
    if (!record || record.groupId !== input.groupId) return null;

    record.description = input.description;
    record.amountPaise = input.amountPaise;
    record.expenseDate = input.expenseDate;
    record.splitMethod = input.splitMethod;
    record.paidBy = input.paidBy;
    record.updatedAt = new Date();
    record.splits = input.splits.map((share) => ({ ...share }));
    return this.copy(record);
  }

  async deleteExpense(groupId: string, expenseId: string): Promise<boolean> {
    const record = this.expenses.get(expenseId);
    if (!record || record.groupId !== groupId) return false;
    this.expenses.delete(expenseId);
    return true;
  }

  async getGroupBalances(groupId: string): Promise<MemberBalance[]> {
    const net = new Map<string, number>();
    for (const userId of this.groups.memberIds(groupId)) net.set(userId, 0);

    for (const expense of this.expenses.values()) {
      if (expense.groupId !== groupId) continue;
      net.set(expense.paidBy, (net.get(expense.paidBy) ?? 0) + expense.amountPaise);
      for (const split of expense.splits) {
        net.set(split.userId, (net.get(split.userId) ?? 0) - split.sharePaise);
      }
    }

    return [...net.entries()].map(([userId, netPaise]) => ({ userId, netPaise }));
  }

  /** Test helper: total number of stored expenses. */
  countExpenses(): number {
    return this.expenses.size;
  }

  private copy(record: ExpenseRecord): Expense {
    return {
      ...record,
      splits: record.splits.map((split) => ({ ...split })),
    };
  }
}
