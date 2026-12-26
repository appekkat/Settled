import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ApiError,
  createExpense,
  deleteExpense,
  fetchBalances,
  fetchExpenses,
  fetchPayments,
  fetchSettleUp,
  recordPayment,
  updateExpense,
  type Expense,
  type ExpenseInput,
  type GroupDetails,
  type MemberBalance,
  type Payment,
  type SplitMethod,
  type Transfer,
  type User,
} from '../api';
import {
  basisPointsToPercentInput,
  formatBasisPoints,
  formatPaise,
  paiseToRupeeInput,
  parsePercentToBasisPoints,
  parseRupeesToPaise,
} from '../money';

interface ExpensesPanelProps {
  user: User;
  group: GroupDetails;
  onSessionExpired: () => void;
}

type LedgerStatus = 'loading' | 'ready' | 'error';

function todayAsInput(): string {
  // Local calendar date on purpose, not UTC, so the box matches the user's day.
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

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ExpensesPanel({ user, group, onSessionExpired }: ExpensesPanelProps) {
  const [status, setStatus] = useState<LedgerStatus>('loading');
  const [loadError, setLoadError] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balances, setBalances] = useState<MemberBalance[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  const [paymentFrom, setPaymentFrom] = useState(user.id);
  const [paymentTo, setPaymentTo] = useState(
    () => group.members.find((member) => member.id !== user.id)?.id ?? user.id,
  );
  const [paymentAmountText, setPaymentAmountText] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [recordingPayment, setRecordingPayment] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayAsInput);
  const [paidBy, setPaidBy] = useState(user.id);
  const [splitMethod, setSplitMethod] = useState<SplitMethod>('equal');
  const [participantIds, setParticipantIds] = useState<string[]>(() =>
    group.members.map((member) => member.id),
  );
  const [exactTexts, setExactTexts] = useState<Record<string, string>>({});
  const [percentTexts, setPercentTexts] = useState<Record<string, string>>({});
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
        const [expenseList, balanceList, transferList, paymentList] = await Promise.all([
          fetchExpenses(group.id),
          fetchBalances(group.id),
          fetchSettleUp(group.id),
          fetchPayments(group.id),
        ]);
        setExpenses(expenseList);
        setBalances(balanceList);
        setTransfers(transferList);
        setPayments(paymentList);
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
    setFormOpen(false);
    setEditingId(null);
    setDescription('');
    setAmountText('');
    setExpenseDate(todayAsInput());
    setPaidBy(user.id);
    setSplitMethod('equal');
    setParticipantIds(group.members.map((member) => member.id));
    setExactTexts({});
    setPercentTexts({});
    setFieldErrors({});
    setFormError('');
    requestAnimationFrame(() => {
      document.getElementById('add-expense-button')?.focus({ preventScroll: true });
    });
  }

  function openAddForm() {
    setEditingId(null);
    setFieldErrors({});
    setFormError('');
    setActionError('');
    setFormOpen(true);
    requestAnimationFrame(() => {
      document.getElementById('expense-form-title')?.scrollIntoView({ block: 'start' });
      document.getElementById('expense-description')?.focus({ preventScroll: true });
    });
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
    setSplitMethod(expense.splitMethod);
    setParticipantIds(expense.splits.map((split) => split.userId));

    const exact: Record<string, string> = {};
    const percent: Record<string, string> = {};
    if (expense.splitMethod === 'exact') {
      for (const split of expense.splits) exact[split.userId] = paiseToRupeeInput(split.sharePaise);
    } else if (expense.splitMethod === 'percentage') {
      for (const split of expense.splits) {
        percent[split.userId] = basisPointsToPercentInput(split.percentBp ?? 0);
      }
    }
    setExactTexts(exact);
    setPercentTexts(percent);
    setFieldErrors({});
    setFormError('');
    setActionError('');
    setFormOpen(true);
    requestAnimationFrame(() => {
      document.getElementById('expense-form-title')?.scrollIntoView({ block: 'start' });
      document.getElementById('expense-description')?.focus({ preventScroll: true });
    });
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

    const base = {
      description: trimmedDescription,
      amountPaise,
      expenseDate,
      paidBy,
    };
    const checkedMembers = group.members.filter((member) => participantIds.includes(member.id));
    let input: ExpenseInput;

    if (splitMethod === 'equal') {
      input = { ...base, splitMethod: 'equal', participantIds };
    } else if (splitMethod === 'exact') {
      const shares: { userId: string; sharePaise: number }[] = [];
      let sum = 0;
      let invalid = false;
      for (const member of checkedMembers) {
        const sharePaise = parseRupeesToPaise(exactTexts[member.id] ?? '');
        if (sharePaise === null) {
          clientErrors[`share-${member.id}`] = 'Enter an amount like 1250 or 1250.50.';
          invalid = true;
        } else {
          shares.push({ userId: member.id, sharePaise });
          sum += sharePaise;
        }
      }
      if (!invalid && shares.length > 0 && sum !== amountPaise) {
        clientErrors.splits = `The shares add up to ${formatPaise(sum)}, but the total is ${formatPaise(amountPaise)}.`;
      }
      if (Object.keys(clientErrors).length > 0) {
        setFieldErrors(clientErrors);
        return;
      }
      input = { ...base, splitMethod: 'exact', splits: shares };
    } else {
      const splits: { userId: string; percentBp: number }[] = [];
      let sum = 0;
      let invalid = false;
      for (const member of checkedMembers) {
        const percentBp = parsePercentToBasisPoints(percentTexts[member.id] ?? '');
        if (percentBp === null) {
          clientErrors[`share-${member.id}`] = 'Enter a percentage like 33.33, up to 100.';
          invalid = true;
        } else {
          splits.push({ userId: member.id, percentBp });
          sum += percentBp;
        }
      }
      if (!invalid && sum !== 10000) {
        clientErrors.splits = `The percentages add up to ${formatBasisPoints(sum)}. They must add up to 100.00%.`;
      }
      if (Object.keys(clientErrors).length > 0) {
        setFieldErrors(clientErrors);
        return;
      }
      input = { ...base, splitMethod: 'percentage', splits };
    }

    setFieldErrors({});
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

  function defaultPaymentTo(fromId: string): string {
    return group.members.find((member) => member.id !== fromId)?.id ?? fromId;
  }

  function prefillPayment(transfer: Transfer) {
    setPaymentFrom(transfer.fromUserId);
    setPaymentTo(transfer.toUserId);
    setPaymentAmountText(paiseToRupeeInput(transfer.amountPaise));
    setPaymentError('');
    document.getElementById('payments-title')?.scrollIntoView({ block: 'start' });
  }

  async function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (recordingPayment) return;
    setPaymentError('');

    const amountPaise = parseRupeesToPaise(paymentAmountText);
    if (!paymentFrom || !paymentTo) {
      setPaymentError('Choose who paid and who received the money.');
      return;
    }
    if (paymentFrom === paymentTo) {
      setPaymentError('Choose two different people.');
      return;
    }
    if (amountPaise === null) {
      setPaymentError('Enter an amount like 1250 or 1250.50, up to ₹1,00,00,000.');
      return;
    }

    setRecordingPayment(true);
    try {
      await recordPayment(group.id, {
        fromUserId: paymentFrom,
        toUserId: paymentTo,
        amountPaise,
      });
      setPaymentAmountText('');
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error.status === 400 && error.fields) {
          setPaymentError(Object.values(error.fields)[0] ?? error.message);
        } else {
          setPaymentError(error.message);
        }
      } else {
        setPaymentError('Something went wrong. Try again.');
      }
    } finally {
      setRecordingPayment(false);
    }
  }

  const hasExpenses = expenses.length > 0;
  const allSettled = hasExpenses && balances.every((balance) => balance.netPaise === 0);
  const hasTwoMembers = group.members.length >= 2;
  const checkedMembers = group.members.filter((member) => participantIds.includes(member.id));

  const amountPreview = parseRupeesToPaise(amountText);
  let exactAssigned = 0;
  for (const member of checkedMembers) {
    exactAssigned += parseRupeesToPaise(exactTexts[member.id] ?? '') ?? 0;
  }
  let percentAssigned = 0;
  for (const member of checkedMembers) {
    percentAssigned += parsePercentToBasisPoints(percentTexts[member.id] ?? '') ?? 0;
  }

  const participantLegend =
    splitMethod === 'equal'
      ? 'Split equally between'
      : splitMethod === 'exact'
        ? 'Enter each person’s amount'
        : 'Enter each person’s percentage';

  // The server sends expenses newest date first. Join neighbours with the same date.
  const expenseGroups: { date: string; items: Expense[] }[] = [];
  for (const expense of expenses) {
    const last = expenseGroups[expenseGroups.length - 1];
    if (last && last.date === expense.expenseDate) {
      last.items.push(expense);
    } else {
      expenseGroups.push({ date: expense.expenseDate, items: [expense] });
    }
  }

  const myNet = balances.find((balance) => balance.userId === user.id)?.netPaise ?? 0;
  const balanceTone = myNet > 0 ? 'get' : myNet < 0 ? 'owe' : 'even';
  const balanceLabel =
    status !== 'ready'
      ? 'Your balance'
      : myNet > 0
        ? 'You get back'
        : myNet < 0
          ? 'You owe'
          : hasExpenses
            ? 'You are settled'
            : 'Your balance';

  return (
    <>
      <section className="balance-band" aria-labelledby="your-balance-title">
        <div className={`balance-hero balance-${balanceTone}`}>
          <h2 id="your-balance-title" className="balance-label">
            {balanceLabel}
          </h2>
          <p className="balance-figure money">
            {status === 'loading'
              ? '…'
              : status === 'error'
                ? '—'
                : formatPaise(Math.abs(myNet))}
          </p>
        </div>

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
          <p className="section-note">No expenses yet. Add one to see who owes what.</p>
        )}

        {status === 'ready' && hasExpenses && (
          <>
            <ul className="balance-list" aria-label="Balance for each member">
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
                        net > 0 ? 'is-get' : net < 0 ? 'is-owe' : 'is-even'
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
            {allSettled && <p className="empty-note">All settled up.</p>}
          </>
        )}
      </section>

      <section className="ledger-section" aria-labelledby="expenses-title">
        <div className="section-head">
          <h2 id="expenses-title" className="section-title">
            Expenses
          </h2>
          {status === 'ready' && !formOpen && (
            <button
              type="button"
              id="add-expense-button"
              className="button-primary"
              onClick={openAddForm}
            >
              Add expense
            </button>
          )}
        </div>

        {formOpen && (
          <form className="ledger-form" onSubmit={handleSubmit} noValidate>
            <div className="form-head">
              <h3 id="expense-form-title" className="subheading">
                {editingId ? 'Edit expense' : 'New expense'}
              </h3>
            </div>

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
                  aria-describedby={
                    fieldErrors.amountPaise ? 'expense-amount-error' : 'expense-amount-hint'
                  }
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

            <div className="form-grid">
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

              <div className="field">
                <label htmlFor="expense-split-method">Split method</label>
                <select
                  id="expense-split-method"
                  value={splitMethod}
                  onChange={(event) => {
                    setSplitMethod(event.target.value as SplitMethod);
                    setFieldErrors({});
                  }}
                  aria-invalid={Boolean(fieldErrors.splitMethod)}
                  aria-describedby={
                    fieldErrors.splitMethod ? 'expense-split-method-error' : undefined
                  }
                >
                  <option value="equal">Equal split</option>
                  <option value="exact">Exact amounts</option>
                  <option value="percentage">Percentages</option>
                </select>
                {fieldErrors.splitMethod && (
                  <p id="expense-split-method-error" className="field-error">
                    {fieldErrors.splitMethod}
                  </p>
                )}
              </div>
            </div>

            <fieldset
              className="participant-field"
              aria-describedby={
                fieldErrors.participantIds || fieldErrors.splits ? 'split-errors' : 'split-hint'
              }
            >
              <legend>{participantLegend}</legend>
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

              {splitMethod !== 'equal' && checkedMembers.length > 0 && (
                <div className="share-list">
                  {checkedMembers.map((member) => {
                    const inputId = `share-${member.id}`;
                    const errorId = `${inputId}-error`;
                    const shareError = fieldErrors[`share-${member.id}`];
                    const isExact = splitMethod === 'exact';
                    return (
                      <div key={member.id} className="share-row">
                        <label htmlFor={inputId} className="share-name">
                          {member.name}
                          {member.id === user.id ? ' (you)' : ''}
                        </label>
                        <div className="share-input-wrap">
                          <input
                            id={inputId}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            className="share-input"
                            placeholder="0.00"
                            value={
                              isExact
                                ? (exactTexts[member.id] ?? '')
                                : (percentTexts[member.id] ?? '')
                            }
                            onChange={(event) => {
                              const value = event.target.value;
                              if (isExact) {
                                setExactTexts((current) => ({ ...current, [member.id]: value }));
                              } else {
                                setPercentTexts((current) => ({
                                  ...current,
                                  [member.id]: value,
                                }));
                              }
                            }}
                            aria-invalid={Boolean(shareError)}
                            aria-describedby={shareError ? errorId : undefined}
                          />
                          <span className="share-unit" aria-hidden="true">
                            {isExact ? '₹' : '%'}
                          </span>
                        </div>
                        {shareError && (
                          <p id={errorId} className="field-error share-error">
                            {shareError}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {splitMethod === 'exact' && amountPreview !== null && (
                    <p className="field-hint" role="status">
                      {amountPreview - exactAssigned >= 0
                        ? `Left to assign: ${formatPaise(amountPreview - exactAssigned)}`
                        : `Over by ${formatPaise(exactAssigned - amountPreview)}`}
                    </p>
                  )}
                  {splitMethod === 'percentage' && (
                    <p className="field-hint" role="status">
                      {10000 - percentAssigned >= 0
                        ? `Left to assign: ${formatBasisPoints(10000 - percentAssigned)}`
                        : `Over by ${formatBasisPoints(percentAssigned - 10000)}`}
                    </p>
                  )}
                </div>
              )}

              {(fieldErrors.participantIds || fieldErrors.splits) && (
                <p id="split-errors" className="field-error" role="alert">
                  {fieldErrors.participantIds ?? fieldErrors.splits}
                </p>
              )}

              <p id="split-hint" className="field-hint">
                {splitMethod === 'equal'
                  ? 'Each chosen person pays an equal share. The payer can be outside the split. Any leftover paise go to the first people in join order.'
                  : splitMethod === 'exact'
                    ? 'Enter a rupee amount for each ticked person. The amounts must add up to the total. The payer can be outside the split.'
                    : 'Enter a percentage for each ticked person, with up to 2 decimals. Percentages must add up to 100. Leftover paise go to the largest remainders.'}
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
              <button
                type="button"
                className="button-secondary"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {status === 'error' && (
          <p className="empty-note">Could not load expenses. Use Try again above.</p>
        )}
        {status === 'ready' && !hasExpenses && (
          <p className="empty-note">No expenses yet.</p>
        )}
        {status === 'ready' && hasExpenses && (
          <>
            {actionError && (
              <p className="form-error" role="alert">
                {actionError}
              </p>
            )}
            {expenseGroups.map((expenseGroup) => (
              <div key={expenseGroup.date} className="date-group">
                <h3 className="date-heading">{formatExpenseDate(expenseGroup.date)}</h3>
                <ul className="ledger-rows">
                  {expenseGroup.items.map((expense) => (
                    <li key={expense.id} className="ledger-row expense-row">
                      <div className="row-main">
                        <span className="row-title">{expense.description}</span>
                        <span className="row-amount money">{formatPaise(expense.amountPaise)}</span>
                      </div>
                      <p className="row-meta">
                        {memberName(expense.paidBy)} paid · {splitLabel(expense.splitMethod)}
                      </p>
                      <p className="row-meta">
                        {expense.splits
                          .map((split) => {
                            const base = `${memberName(split.userId)} ${formatPaise(split.sharePaise)}`;
                            return expense.splitMethod === 'percentage' && split.percentBp !== null
                              ? `${base} (${formatBasisPoints(split.percentBp)})`
                              : base;
                          })
                          .join(', ')}
                      </p>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => startEdit(expense)}
                          disabled={saving || deletingId === expense.id}
                          aria-label={`Edit ${expense.description}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-button text-danger"
                          onClick={() => void handleDelete(expense)}
                          disabled={saving || deletingId === expense.id}
                          aria-label={`Delete ${expense.description}`}
                        >
                          {deletingId === expense.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        )}
      </section>

      <section className="ledger-section" aria-labelledby="settle-up-title">
        <h2 id="settle-up-title" className="section-title">
          Settle up
        </h2>
        <p className="section-note">
          These payments clear all balances with the fewest payments.
        </p>
        {status === 'loading' && (
          <div className="status status-checking" role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>Loading the settle-up list…</span>
          </div>
        )}
        {status === 'error' && (
          <p className="empty-note">Could not load the settle-up list. Use Try again above.</p>
        )}
        {status === 'ready' && transfers.length === 0 && (
          <p className="empty-note">All settled up.</p>
        )}
        {status === 'ready' && transfers.length > 0 && (
          <ul className="sentence-list">
            {transfers.map((transfer, index) => (
              <li
                key={`${transfer.fromUserId}-${transfer.toUserId}-${index}`}
                className="sentence-row"
              >
                <p className="sentence">
                  {memberName(transfer.fromUserId)} pays {memberName(transfer.toUserId)}{' '}
                  <span className="sentence-amount money">
                    {formatPaise(transfer.amountPaise)}
                  </span>
                </p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => prefillPayment(transfer)}
                  disabled={!hasTwoMembers || recordingPayment || saving}
                  aria-label={`Use payment from ${memberName(transfer.fromUserId)} to ${memberName(transfer.toUserId)}`}
                >
                  Use this payment
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ledger-section" aria-labelledby="payments-title">
        <h2 id="payments-title" className="section-title">
          Payments
        </h2>
        <p className="section-note">
          Record money sent between members. Recorded payments change the balances. Payments
          stay in history if expenses change later.
        </p>
        {status === 'loading' && (
          <div className="status status-checking" role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>Loading payments…</span>
          </div>
        )}
        {status !== 'loading' && !hasTwoMembers && (
          <p className="empty-note">Add another member before you record a payment.</p>
        )}
        {status !== 'loading' && hasTwoMembers && (
          <form className="ledger-form payment-form" onSubmit={handleRecordPayment} noValidate>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="payment-from">From</label>
                <select
                  id="payment-from"
                  value={paymentFrom}
                  onChange={(event) => {
                    const nextFrom = event.target.value;
                    setPaymentFrom(nextFrom);
                    if (paymentTo === nextFrom) setPaymentTo(defaultPaymentTo(nextFrom));
                  }}
                >
                  {group.members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                      {member.id === user.id ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="payment-to">To</label>
                <select
                  id="payment-to"
                  value={paymentTo}
                  onChange={(event) => setPaymentTo(event.target.value)}
                >
                  {group.members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                      {member.id === user.id ? ' (you)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="payment-amount">Amount (₹)</label>
              <input
                id="payment-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="1250.50"
                value={paymentAmountText}
                onChange={(event) => setPaymentAmountText(event.target.value)}
              />
            </div>
            {paymentError && (
              <p className="form-error" role="alert">
                {paymentError}
              </p>
            )}
            <div className="form-actions">
              <button type="submit" className="button-secondary" disabled={recordingPayment}>
                {recordingPayment ? 'Recording payment…' : 'Record payment'}
              </button>
            </div>
          </form>
        )}

        <h3 className="subheading">Payment history</h3>
        {status === 'ready' && payments.length === 0 && (
          <p className="empty-note">No payments recorded yet.</p>
        )}
        {status === 'ready' && payments.length > 0 && (
          <ul className="sentence-list">
            {payments.map((payment) => (
              <li key={payment.id} className="sentence-row payment-row">
                <p className="sentence">
                  {memberName(payment.fromUserId)} paid {memberName(payment.toUserId)}{' '}
                  <span className="sentence-amount money">
                    {formatPaise(payment.amountPaise)}
                  </span>
                </p>
                <p className="row-meta">
                  Recorded by {memberName(payment.recordedBy)}
                  {payment.recordedBy === user.id ? ' (you)' : ''} ·{' '}
                  {formatDateTime(payment.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
