import { withTransaction, type Queryable } from '../db/queryable.js';
import { simplifyDebts } from '../settlements/settle-up.js';
import type { SplitShare } from './split.js';

export type SplitMethod = 'equal' | 'exact' | 'percentage';

export interface ExpenseSplit {
  userId: string;
  sharePaise: number;
  percentBp: number | null;
}

export interface Expense {
  id: string;
  groupId: string;
  description: string;
  amountPaise: number;
  /** Calendar date in YYYY-MM-DD form. */
  expenseDate: string;
  splitMethod: SplitMethod;
  paidBy: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  splits: ExpenseSplit[];
}

export interface MemberBalance {
  userId: string;
  /** Positive means the member gets money back. Negative means the member owes money. */
  netPaise: number;
}

export interface Payment {
  id: string;
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  recordedBy: string;
  createdAt: Date;
}

export interface CreatePaymentInput {
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
  recordedBy: string;
}

export interface ConfirmSettlementInput {
  groupId: string;
  fromUserId: string;
  /** The receiver. This is always the signed-in user for a "Got it" confirmation. */
  toUserId: string;
  amountPaise: number;
  recordedBy: string;
}

export type ConfirmSettlementResult =
  | { ok: true; payment: Payment }
  | { ok: false; reason: 'not_pending' | 'amount_changed'; currentAmountPaise: number | null };

export interface SaveExpenseInput {
  groupId: string;
  description: string;
  amountPaise: number;
  expenseDate: string;
  splitMethod: SplitMethod;
  paidBy: string;
  splits: SplitShare[];
}

export interface CreateExpenseInput extends SaveExpenseInput {
  createdBy: string;
}

export interface UpdateExpenseInput extends SaveExpenseInput {
  expenseId: string;
}

export interface ExpensesRepository {
  listExpensesForGroup(groupId: string): Promise<Expense[]>;
  /** Saves the expense and its splits together in one transaction. */
  createExpense(input: CreateExpenseInput): Promise<Expense>;
  /** Replaces the expense and all its splits in one transaction. Null when it is not in the group. */
  updateExpense(input: UpdateExpenseInput): Promise<Expense | null>;
  deleteExpense(groupId: string, expenseId: string): Promise<boolean>;
  /** Net balance (paid minus owed, adjusted for recorded payments) for every member, in join order. */
  getGroupBalances(groupId: string): Promise<MemberBalance[]>;
  /** Recorded payments for the group, newest first. */
  listPaymentsForGroup(groupId: string): Promise<Payment[]>;
  createPayment(input: CreatePaymentInput): Promise<Payment>;
  /**
   * Records a settlement line when the receiver confirms it. Checks the current
   * settle-up list in a transaction, so the same line cannot be recorded twice.
   */
  confirmSettlement(input: ConfirmSettlementInput): Promise<ConfirmSettlementResult>;
}

interface ExpenseRow {
  id: string;
  group_id: string;
  description: string;
  amount_paise: string | number;
  expense_date: string;
  split_method: SplitMethod;
  paid_by: string;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

interface SplitRow {
  expense_id: string;
  user_id: string;
  share_paise: string | number;
  percent_bp: number | null;
}

const EXPENSE_RETURNING = `id, group_id, description, amount_paise,
  to_char(expense_date, 'YYYY-MM-DD') AS expense_date, split_method,
  paid_by, created_by, created_at, updated_at`;

function toExpense(row: ExpenseRow, splits: ExpenseSplit[]): Expense {
  return {
    id: row.id,
    groupId: row.group_id,
    description: row.description,
    amountPaise: Number(row.amount_paise),
    expenseDate: row.expense_date,
    splitMethod: row.split_method,
    paidBy: row.paid_by,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    splits,
  };
}

function toSplits(shares: SplitShare[]): ExpenseSplit[] {
  return shares.map((share) => ({
    userId: share.userId,
    sharePaise: share.sharePaise,
    percentBp: share.percentBp,
  }));
}

interface BalanceRow {
  user_id: string;
  net_paise: string | number;
}

interface PaymentRow {
  id: string;
  group_id: string;
  from_user_id: string;
  to_user_id: string;
  amount_paise: string | number;
  recorded_by: string;
  created_at: Date;
}

async function queryGroupBalances(db: Queryable, groupId: string): Promise<MemberBalance[]> {
  // Balances are always calculated on read:
  // paid - owed + payments sent - payments received.
  const result = await db.query(
    `SELECT gm.user_id,
            COALESCE(paid.total, 0) - COALESCE(owed.total, 0)
              + COALESCE(sent.total, 0) - COALESCE(received.total, 0) AS net_paise
     FROM group_members gm
     LEFT JOIN (
       SELECT e.paid_by AS user_id, SUM(e.amount_paise) AS total
       FROM expenses e
       WHERE e.group_id = $1
       GROUP BY e.paid_by
     ) paid ON paid.user_id = gm.user_id
     LEFT JOIN (
       SELECT es.user_id, SUM(es.share_paise) AS total
       FROM expense_splits es
       WHERE es.group_id = $1
       GROUP BY es.user_id
     ) owed ON owed.user_id = gm.user_id
     LEFT JOIN (
       SELECT s.from_user_id AS user_id, SUM(s.amount_paise) AS total
       FROM settlements s
       WHERE s.group_id = $1
       GROUP BY s.from_user_id
     ) sent ON sent.user_id = gm.user_id
     LEFT JOIN (
       SELECT s.to_user_id AS user_id, SUM(s.amount_paise) AS total
       FROM settlements s
       WHERE s.group_id = $1
       GROUP BY s.to_user_id
     ) received ON received.user_id = gm.user_id
     WHERE gm.group_id = $1
     ORDER BY gm.joined_at ASC, gm.user_id ASC`,
    [groupId],
  );
  return (result.rows as BalanceRow[]).map((row) => ({
    userId: row.user_id,
    netPaise: Number(row.net_paise),
  }));
}

async function insertPayment(db: Queryable, input: CreatePaymentInput): Promise<Payment> {
  const result = await db.query(
    `INSERT INTO settlements (group_id, from_user_id, to_user_id, amount_paise, recorded_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, group_id, from_user_id, to_user_id, amount_paise, recorded_by, created_at`,
    [
      input.groupId,
      input.fromUserId,
      input.toUserId,
      input.amountPaise,
      input.recordedBy,
    ],
  );
  const row = result.rows[0] as PaymentRow | undefined;
  if (!row) throw new Error('Payment insert returned no row.');
  return {
    id: row.id,
    groupId: row.group_id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    amountPaise: Number(row.amount_paise),
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  };
}

async function insertSplits(
  tx: Queryable,
  expenseId: string,
  groupId: string,
  splits: ExpenseSplit[],
): Promise<void> {
  await tx.query(
    `INSERT INTO expense_splits (expense_id, group_id, user_id, share_paise, percent_bp)
     SELECT $1, $2, s.user_id, s.share_paise, s.percent_bp
     FROM unnest($3::uuid[], $4::bigint[], $5::integer[])
       AS s(user_id, share_paise, percent_bp)`,
    [
      expenseId,
      groupId,
      splits.map((split) => split.userId),
      splits.map((split) => split.sharePaise),
      splits.map((split) => split.percentBp),
    ],
  );
}

export function createPgExpensesRepository(db: Queryable): ExpensesRepository {
  return {
    async listExpensesForGroup(groupId) {
      const expenseResult = await db.query(
        `SELECT ${EXPENSE_RETURNING}
         FROM expenses
         WHERE group_id = $1
         ORDER BY expense_date DESC, created_at DESC, id DESC`,
        [groupId],
      );
      const rows = expenseResult.rows as ExpenseRow[];
      if (rows.length === 0) return [];

      const splitResult = await db.query(
        `SELECT es.expense_id, es.user_id, es.share_paise, es.percent_bp
         FROM expense_splits es
         JOIN group_members gm ON gm.group_id = es.group_id AND gm.user_id = es.user_id
         WHERE es.group_id = $1
         ORDER BY gm.joined_at ASC, gm.user_id ASC`,
        [groupId],
      );
      const splitsByExpense = new Map<string, ExpenseSplit[]>();
      for (const row of splitResult.rows as SplitRow[]) {
        const list = splitsByExpense.get(row.expense_id) ?? [];
        list.push({
          userId: row.user_id,
          sharePaise: Number(row.share_paise),
          percentBp: row.percent_bp,
        });
        splitsByExpense.set(row.expense_id, list);
      }

      return rows.map((row) => toExpense(row, splitsByExpense.get(row.id) ?? []));
    },

    async createExpense(input) {
      return withTransaction(db, async (tx) => {
        const result = await tx.query(
          `INSERT INTO expenses
             (group_id, description, amount_paise, expense_date, split_method, paid_by, created_by)
           VALUES ($1, $2, $3, $4::date, $5, $6, $7)
           RETURNING ${EXPENSE_RETURNING}`,
          [
            input.groupId,
            input.description,
            input.amountPaise,
            input.expenseDate,
            input.splitMethod,
            input.paidBy,
            input.createdBy,
          ],
        );
        const row = result.rows[0] as ExpenseRow | undefined;
        if (!row) throw new Error('Expense insert returned no row.');

        const splits = toSplits(input.splits);
        await insertSplits(tx, row.id, input.groupId, splits);
        return toExpense(row, splits);
      });
    },

    async updateExpense(input) {
      return withTransaction(db, async (tx) => {
        const result = await tx.query(
          `UPDATE expenses
           SET description = $3,
               amount_paise = $4,
               expense_date = $5::date,
               split_method = $6,
               paid_by = $7,
               updated_at = now()
           WHERE id = $1 AND group_id = $2
           RETURNING ${EXPENSE_RETURNING}`,
          [
            input.expenseId,
            input.groupId,
            input.description,
            input.amountPaise,
            input.expenseDate,
            input.splitMethod,
            input.paidBy,
          ],
        );
        const row = result.rows[0] as ExpenseRow | undefined;
        if (!row) return null;

        await tx.query(
          'DELETE FROM expense_splits WHERE expense_id = $1 AND group_id = $2',
          [input.expenseId, input.groupId],
        );
        const splits = toSplits(input.splits);
        await insertSplits(tx, row.id, input.groupId, splits);
        return toExpense(row, splits);
      });
    },

    async deleteExpense(groupId, expenseId) {
      // Splits are removed by the ON DELETE CASCADE foreign key.
      const result = await db.query(
        'DELETE FROM expenses WHERE id = $1 AND group_id = $2 RETURNING id',
        [expenseId, groupId],
      );
      return result.rows.length > 0;
    },

    async getGroupBalances(groupId) {
      return queryGroupBalances(db, groupId);
    },

    async listPaymentsForGroup(groupId) {
      const result = await db.query(
        `SELECT id, group_id, from_user_id, to_user_id, amount_paise, recorded_by, created_at
         FROM settlements
         WHERE group_id = $1
         ORDER BY created_at DESC, id DESC`,
        [groupId],
      );
      return (result.rows as PaymentRow[]).map((row) => ({
        id: row.id,
        groupId: row.group_id,
        fromUserId: row.from_user_id,
        toUserId: row.to_user_id,
        amountPaise: Number(row.amount_paise),
        recordedBy: row.recorded_by,
        createdAt: row.created_at,
      }));
    },

    async createPayment(input) {
      return insertPayment(db, input);
    },

    async confirmSettlement(input) {
      return withTransaction(db, async (tx) => {
        // Lock the group row. Two confirmations for the same line run one after
        // the other, so the second one sees the new balances and cannot record
        // the payment again.
        await tx.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [input.groupId]);

        const balances = await queryGroupBalances(tx, input.groupId);
        const transfer = simplifyDebts(balances).find(
          (item) =>
            item.fromUserId === input.fromUserId && item.toUserId === input.toUserId,
        );
        if (!transfer) {
          return { ok: false, reason: 'not_pending', currentAmountPaise: null };
        }
        if (transfer.amountPaise !== input.amountPaise) {
          return {
            ok: false,
            reason: 'amount_changed',
            currentAmountPaise: transfer.amountPaise,
          };
        }

        const payment = await insertPayment(tx, {
          groupId: input.groupId,
          fromUserId: input.fromUserId,
          toUserId: input.toUserId,
          amountPaise: input.amountPaise,
          recordedBy: input.recordedBy,
        });
        return { ok: true, payment };
      });
    },
  };
}
