import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  createExpense,
  deleteExpense,
  fetchBalances,
  fetchExpenses,
  updateExpense,
  type Expense,
  type ExpenseInput,
  type GroupDetails,
  type MemberBalance,
  type User,
} from '../api';
import { formatPaise, paiseToRupeeInput, parseRupeesToPaise } from '../money';

interface ExpensesPanelProps {
  user: User;
  group: GroupDetails;
  onSessionExpired: () => void;
}

type LedgerStatus = 'loading' | 'ready' | 'error';

function todayAsInput(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatExpenseDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1] ?? ''), Number(match[2] ?? '') - 1, Number(match[3] ?? ''));
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function splitLabel(method: Expense['splitMethod']): string {
  if (method === 'exact') return 'Exact amounts';
  if (method === 'percentage') return 'Percentages';
  return 'Equal split';
}

export function ExpensesPanel({ user, group, onSessionExpired }: ExpensesPanelProps) {
  const [status, setStatus] = useState<LedgerStatus>('loading');
  const [loadError, setLoadError] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balances, setBalances] = useState<MemberBalance[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayAsInput);
  const [paidBy, setPaidBy] = useState(user.id);
  const [participantIds, setParticipantIds] = useState<string[]>(() =>
    group.members.map((member) => member.id),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [deletingId, setDeletingId] = useState('');

  const loadLedger = useCallback(
    async (showLoading: boolean) => {
      if (showLoading) setStatus('loading');
      setLoadError('');
      try {
        const [expenseList, balanceList] = await Promise.all([
          fetchExpenses(group.id),
          fetchBalances(group.id),
        ]);
        setExpenses(expenseList);
        setBalances(balanceList);
        setStatus('ready');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
          return;
        }
        setLoadError(
          error instanceof ApiError ? error.message : 'Something went wrong. Try again.',
        );
        setStatus('error');
      }
    },
    [group.id, onSessionExpired],
  );

  useEffect(() => {
    void loadLedger(true);
  }, [loadLedger]);

  function memberName(id: string): string {
    return group.members.find((member) => member.id === id)?.name ?? 'Member';
  }

  function resetForm() {
    setEditingId(null);
    setDescription('');
    setAmountText('');
    setExpenseDate(todayAsInput());
    setPaidBy(user.id);
    setParticipantIds(group.members.map((member) => member.id));
    setFieldErrors({});
    setFormError('');
  }

  function toggleParticipant(id: string) {
    setParticipantIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function startEdit(expense: Expense) {
    setEditingId(expense.id);
    setDescription(expense.description);
    setAmountText(paiseToRupeeInput(expense.amountPaise));
    setExpenseDate(expense.expenseDate);
    setPaidBy(expense.paidBy);
    setParticipantIds(expense.splits.map((split) => split.userId));
    setFieldErrors({});
    setFormError('');
    setActionError('');
    document.getElementById('expense-form-title')?.scrollIntoView({ block: 'start' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    setFormError('');
    setActionError('');

    const clientErrors: Record<string, string> = {};
    const trimmedDescription = description.trim();
    if (trimmedDescription.length === 0) clientErrors.description = 'Enter a description.';
    const amountPaise = parseRupeesToPaise(amountText);
    if (amountPaise === null) {
      clientErrors.amountPaise = 'Enter an amount like 1250 or 1250.50, up to ₹1,00,00,000.';
    }
    if (!expenseDate) clientErrors.expenseDate = 'Choose a date.';
    if (!paidBy) clientErrors.paidBy = 'Choose who paid.';
    if (participantIds.length === 0) {
      clientErrors.participantIds = 'Choose at least one person to split with.';
    }

    if (Object.keys(clientErrors).length > 0 || amountPaise === null) {
      setFieldErrors(clientErrors);
      return;
    }

    const input: ExpenseInput = {
      description: trimmedDescription,
      amountPaise,
      expenseDate,
      paidBy,
      splitMethod: 'equal',
      participantIds,
    };

    setSaving(true);
    try {
      if (editingId) {
        await updateExpense(group.id, editingId, input);
      } else {
        await createExpense(group.id, input);
      }
      resetForm();
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error.status === 400 && error.fields) {
          setFieldErrors(error.fields);
        } else if (error.status === 404) {
          setFormError('This expense was not found. The list has been refreshed.');
          resetForm();
          await loadLedger(false);
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('Something went wrong. Try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(expense: Expense) {
    if (deletingId || saving) return;
    if (!window.confirm(`Delete "${expense.description}"?`)) return;

    setDeletingId(expense.id);
    setActionError('');
    try {
      await deleteExpense(group.id, expense.id);
      if (editingId === expense.id) resetForm();
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error.status === 404) {
          if (editingId === expense.id) resetForm();
          await loadLedger(false);
          setActionError('That expense was already deleted.');
        } else {
          setActionError(error.message);
        }
      } else {
        setActionError('Something went wrong. Try again.');
      }
    } finally {
      setDeletingId('');
    }
  }

  const hasExpenses = expenses.length > 0;
  const allSettled = hasExpenses && balances.every((balance) => balance.netPaise === 0);

  return (
    <>
      <section className="card" aria-labelledby="balances-title">
        <h2 id="balances-title" className="card-heading">
          Balances
        </h2>
        {status === 'loading' && (
          <div className="status status-checking" role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>Loading expenses and balances…</span>
          </div>
        )}
        {status === 'error' && (
          <>
            <p className="form-error" role="alert">
              {loadError || 'Something went wrong. Try again.'}
            </p>
            <button
              type="button"
              className="button-primary error-retry"
              onClick={() => void loadLedger(true)}
            >
              Try again
            </button>
          </>
        )}
        {status === 'ready' && !hasExpenses && (
          <p className="card-text empty-note">
            No expenses yet. Add one to see who owes what.
          </p>
        )}
        {status === 'ready' && hasExpenses && (
          <>
            <p className="card-text">
              Positive amounts are money to get back. Negative amounts are money to pay.
            </p>
            <ul className="balance-list">
              {balances.map((balance) => {
                const net = balance.netPaise;
                const name = memberName(balance.userId);
                return (
                  <li key={balance.userId} className="balance-row">
                    <span className="member-name">
                      {name}
                      {balance.userId === user.id ? ' (you)' : ''}
                    </span>
                    <span
                      className={`balance-amount ${
                        net > 0 ? 'balance-gets' : net < 0 ? 'balance-owes' : 'balance-even'
                      }`}
                    >
                      {net > 0
                        ? `Gets back ${formatPaise(net)}`
                        : net < 0
                          ? `Owes ${formatPaise(-net)}`
                          : 'Settled'}
                    </span>
                  </li>
                );
              })}
            </ul>
            {allSettled && <p className="card-text empty-note">All settled up.</p>}
          </>
        )}
      </section>

      <section className="card" aria-labelledby="expense-form-title">
        <h2 id="expense-form-title" className="card-heading">
          {editingId ? 'Edit expense' : 'Add an expense'}
        </h2>
        <form className="form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="expense-description">Description</label>
            <input
              id="expense-description"
              type="text"
              maxLength={120}
              placeholder="Dinner at the beach shack"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={fieldErrors.description ? 'expense-description-error' : undefined}
            />
            {fieldErrors.description && (
              <p id="expense-description-error" className="field-error">
                {fieldErrors.description}
              </p>
            )}
          </div>

          <div className="form-grid">
            <div className="field">
              <label htmlFor="expense-amount">Amount (₹)</label>
              <input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="1250.50"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                aria-invalid={Boolean(fieldErrors.amountPaise)}
                aria-describedby={fieldErrors.amountPaise ? 'expense-amount-error' : 'expense-amount-hint'}
              />
              {fieldErrors.amountPaise ? (
                <p id="expense-amount-error" className="field-error">
                  {fieldErrors.amountPaise}
                </p>
              ) : (
                <p id="expense-amount-hint" className="field-hint">
                  Up to ₹1,00,00,000. Use paise like 1250.50.
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="expense-date">Date</label>
              <input
                id="expense-date"
                type="date"
                value={expenseDate}
                onChange={(event) => setExpenseDate(event.target.value)}
                aria-invalid={Boolean(fieldErrors.expenseDate)}
                aria-describedby={fieldErrors.expenseDate ? 'expense-date-error' : undefined}
              />
              {fieldErrors.expenseDate && (
                <p id="expense-date-error" className="field-error">
                  {fieldErrors.expenseDate}
                </p>
              )}
            </div>
          </div>

          <div className="field">
            <label htmlFor="expense-paid-by">Paid by</label>
            <select
              id="expense-paid-by"
              value={paidBy}
              onChange={(event) => setPaidBy(event.target.value)}
              aria-invalid={Boolean(fieldErrors.paidBy)}
              aria-describedby={fieldErrors.paidBy ? 'expense-paid-by-error' : undefined}
            >
              {group.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                  {member.id === user.id ? ' (you)' : ''}
                </option>
              ))}
            </select>
            {fieldErrors.paidBy && (
              <p id="expense-paid-by-error" className="field-error">
                {fieldErrors.paidBy}
              </p>
            )}
          </div>

          <fieldset className="participant-field">
            <legend>Split equally between</legend>
            <div className="check-list">
              {group.members.map((member) => (
                <label key={member.id} className="check-row">
                  <input
                    type="checkbox"
                    checked={participantIds.includes(member.id)}
                    onChange={() => toggleParticipant(member.id)}
                  />
                  <span>
                    {member.name}
                    {member.id === user.id ? ' (you)' : ''}
                  </span>
                </label>
              ))}
            </div>
            {fieldErrors.participantIds && (
              <p className="field-error">{fieldErrors.participantIds}</p>
            )}
            <p className="field-hint">
              Each chosen person pays an equal share. The payer can be outside the split. Any
              leftover paise go to the first people in join order.
            </p>
          </fieldset>

          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <div className="form-actions">
            <button type="submit" className="button-primary" disabled={saving}>
              {saving
                ? editingId
                  ? 'Saving…'
                  : 'Adding…'
                : editingId
                  ? 'Save changes'
                  : 'Add expense'}
            </button>
            {editingId && (
              <button
                type="button"
                className="button-secondary"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="card" aria-labelledby="expenses-title">
        <h2 id="expenses-title" className="card-heading">
          Expenses
        </h2>
        {status === 'error' && (
          <p className="card-text empty-note">Could not load expenses. Use Try again above.</p>
        )}
        {status === 'ready' && !hasExpenses && (
          <p className="card-text empty-note">No expenses yet.</p>
        )}
        {status === 'ready' && hasExpenses && (
          <>
            {actionError && (
              <p className="form-error" role="alert">
                {actionError}
              </p>
            )}
            <ul className="expense-list">
              {expenses.map((expense) => (
                <li key={expense.id} className="expense-item">
                  <div className="expense-head">
                    <span className="expense-title">{expense.description}</span>
                    <span className="expense-amount">{formatPaise(expense.amountPaise)}</span>
                  </div>
                  <p className="expense-meta">
                    {formatExpenseDate(expense.expenseDate)} · {memberName(expense.paidBy)} paid
                  </p>
                  <p className="expense-split">
                    {splitLabel(expense.splitMethod)}:{' '}
                    {expense.splits
                      .map(
                        (split) =>
                          `${memberName(split.userId)} ${formatPaise(split.sharePaise)}`,
                      )
                      .join(', ')}
                  </p>
                  <div className="expense-actions">
                    <button
                      type="button"
                      className="button-secondary button-small"
                      onClick={() => startEdit(expense)}
                      disabled={saving || deletingId === expense.id}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="button-secondary button-small button-danger"
                      onClick={() => void handleDelete(expense)}
                      disabled={saving || deletingId === expense.id}
                    >
                      {deletingId === expense.id ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
