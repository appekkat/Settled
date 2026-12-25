import { describe, expect, it } from 'vitest';
import { withTransaction, type Queryable } from '../src/db/queryable.js';
import { createPgExpensesRepository } from '../src/expenses/repository.js';
import { splitEqually } from '../src/expenses/split.js';

const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';

const EXPENSE_ROW = {
  id: '44444444-4444-4444-8444-444444444444',
  group_id: GROUP_ID,
  description: 'Dinner',
  amount_paise: '30000',
  expense_date: '2026-12-24',
  split_method: 'equal',
  paid_by: USER_ID,
  created_by: USER_ID,
  created_at: new Date('2026-12-24T10:00:00Z'),
  updated_at: new Date('2026-12-24T10:00:00Z'),
};

/** Fake pool that records each statement and can fail the split insert. */
class ScriptedPool {
  readonly events: string[] = [];
  released = 0;

  constructor(private readonly failOnSplits = false) {}

  private async run(text: string): Promise<{ rows: unknown[] }> {
    const sql = text.trim();
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      this.events.push(sql);
      return { rows: [] };
    }
    if (sql.startsWith('INSERT INTO expenses')) {
      this.events.push('insert-expense');
      return { rows: [EXPENSE_ROW] };
    }
    if (sql.startsWith('INSERT INTO expense_splits')) {
      this.events.push('insert-splits');
      if (this.failOnSplits) throw new Error('split insert failed');
      return { rows: [] };
    }
    this.events.push('other');
    return { rows: [] };
  }

  async query(text: string): Promise<{ rows: unknown[] }> {
    return this.run(text);
  }

  async connect() {
    return {
      query: (text: string) => this.run(text),
      release: () => {
        this.released += 1;
      },
    };
  }
}

function expenseInput() {
  return {
    groupId: GROUP_ID,
    description: 'Dinner',
    amountPaise: 30000,
    expenseDate: '2026-12-24',
    splitMethod: 'equal' as const,
    paidBy: USER_ID,
    createdBy: USER_ID,
    splits: splitEqually(30000, [USER_ID, OTHER_ID]),
  };
}

describe('Database transactions', () => {
  it('commits successful work and rolls back failed work on the same client', async () => {
    const events: string[] = [];
    let released = 0;
    const pool = {
      async query() {
        return { rows: [] };
      },
      async connect() {
        return {
          async query(text: string) {
            events.push(text);
            return { rows: [] };
          },
          release() {
            released += 1;
          },
        };
      },
    } as unknown as Queryable;

    const result = await withTransaction(pool, async (tx) => {
      await tx.query('INSERT first');
      return 'saved';
    });
    expect(result).toBe('saved');
    expect(events).toEqual(['BEGIN', 'INSERT first', 'COMMIT']);
    expect(released).toBe(1);

    events.length = 0;
    released = 0;

    await expect(
      withTransaction(pool, async (tx) => {
        await tx.query('INSERT second');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(events).toEqual(['BEGIN', 'INSERT second', 'ROLLBACK']);
    expect(released).toBe(1);
  });

  it('saves the expense and its splits in one transaction', async () => {
    const pool = new ScriptedPool();
    const repository = createPgExpensesRepository(pool as unknown as Queryable);

    const expense = await repository.createExpense(expenseInput());

    expect(pool.events).toEqual(['BEGIN', 'insert-expense', 'insert-splits', 'COMMIT']);
    expect(pool.released).toBe(1);
    expect(expense.amountPaise).toBe(30000);
    expect(expense.splits).toEqual([
      { userId: USER_ID, sharePaise: 15000, percentBp: null },
      { userId: OTHER_ID, sharePaise: 15000, percentBp: null },
    ]);
  });

  it('rolls back the expense when a split fails to save', async () => {
    const pool = new ScriptedPool(true);
    const repository = createPgExpensesRepository(pool as unknown as Queryable);

    await expect(repository.createExpense(expenseInput())).rejects.toThrow('split insert failed');

    expect(pool.events).toEqual(['BEGIN', 'insert-expense', 'insert-splits', 'ROLLBACK']);
    expect(pool.events).not.toContain('COMMIT');
    expect(pool.released).toBe(1);
  });
});
