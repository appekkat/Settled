import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  ApiError,
  confirmSettlement,
  createExpense,
  deleteExpense,
  fetchBalances,
  fetchExpenses,
  fetchMyUpi,
  fetchPayments,
  fetchSettleUp,
  recordPayment,
  updateExpense,
  updateMyUpi,
  type Expense,
  type ExpenseInput,
  type GroupDetails,
  type LiveChangeEvent,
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
import { CoinMascot, type CoinMood } from './CoinMascot';
import { Dropdown, type DropdownOption } from './Dropdown';
import { FaceAvatar, memberColorFor } from './FaceAvatar';
import { HeroCoins, HeroWaves } from './HeroDecor';
import { QrCode, buildUpiUri } from './QrCode';
import { RollingMoney } from './RollingMoney';
import { Sheet } from './Sheet';
import { ButtonProgress, DrawnCheck, SkeletonRows } from './ui';

interface ExpensesPanelProps {
  user: User;
  group: GroupDetails;
  onSessionExpired: () => void;
  inviteSection: ReactNode;
  /** Increases on every live change, tab wake or network return. */
  liveTick?: number;
  /** The latest live change signal, used to warn about edit conflicts. */
  liveEvent?: (LiveChangeEvent & { seq: number }) | null;
}

type LedgerStatus = 'loading' | 'ready' | 'error';
type TabId = 'expenses' | 'settle' | 'members';

const TABS: { id: TabId; label: string }[] = [
  { id: 'expenses', label: 'Expenses' },
  { id: 'settle', label: 'Settle up' },
  { id: 'members', label: 'Members' },
];

const HOLD_MS = 800;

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

function SplitMethodIcon({ method }: { method: SplitMethod }) {
  return (
    <svg
      className="dropdown-glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {method === 'equal' && (
        <path
          d="M5 8h14M5 12h14M5 16h14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}
      {method === 'exact' && (
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="12" cy="12" r="8" />
          <path d="M9 8h6M9 11h6M9.5 8c4 0 4 5-.5 5l5 4" strokeLinejoin="round" />
        </g>
      )}
      {method === 'percentage' && (
        <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="7.5" cy="7.5" r="2.2" />
          <circle cx="16.5" cy="16.5" r="2.2" />
          <path d="M18 6L6 18" />
        </g>
      )}
    </svg>
  );
}

const SPLIT_METHOD_OPTIONS: DropdownOption[] = [
  { value: 'equal', label: 'Equal split', icon: <SplitMethodIcon method="equal" /> },
  { value: 'exact', label: 'Exact amounts', icon: <SplitMethodIcon method="exact" /> },
  { value: 'percentage', label: 'Percentages', icon: <SplitMethodIcon method="percentage" /> },
];

function ArrowRight() {
  return (
    <svg
      className="receipt-arrow"
      viewBox="0 0 24 12"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M1 6h20M16 1l5 5-5 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Chevron() {
  return (
    <svg
      className="expense-card-caret"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 6l5 5 5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface HoldToDeleteProps {
  description: string;
  busy: boolean;
  disabled: boolean;
  onConfirm: () => void;
}

/** Delete key that needs a steady press, with mouse, touch or keyboard, to confirm. */
function HoldToDelete({ description, busy, disabled, onConfirm }: HoldToDeleteProps) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const holdingRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function startHold() {
    if (disabled || busy || holdingRef.current) return;
    holdingRef.current = true;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      holdingRef.current = false;
      setHolding(false);
      onConfirmRef.current();
    }, HOLD_MS);
  }

  function stopHold() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (holdingRef.current) {
      holdingRef.current = false;
      setHolding(false);
    }
  }

  return (
    <button
      type="button"
      className="text-button text-danger hold-button"
      data-holding={holding ? 'true' : 'false'}
      disabled={disabled || busy}
      aria-label={`Delete ${description}. Press and hold to confirm.`}
      onPointerDown={(event) => {
        if (event.button === 0 || event.pointerType !== 'mouse') startHold();
      }}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onKeyDown={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          if (!event.repeat) startHold();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          stopHold();
        }
      }}
      onBlur={stopHold}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => event.preventDefault()}
    >
      <span className="hold-fill" aria-hidden="true" />
      <span className="hold-label">
        {busy ? 'Deleting…' : holding ? 'Keep holding…' : 'Delete'}
      </span>
    </button>
  );
}

export function ExpensesPanel({
  user,
  group,
  onSessionExpired,
  inviteSection,
  liveTick = 0,
  liveEvent = null,
}: ExpensesPanelProps) {
  const [status, setStatus] = useState<LedgerStatus>('loading');
  const [loadError, setLoadError] = useState('');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balances, setBalances] = useState<MemberBalance[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tab, setTab] = useState<TabId>('expenses');
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
  const [collapsingId, setCollapsingId] = useState('');

  const [myUpiId, setMyUpiId] = useState<string | null>(null);
  const [upiEditing, setUpiEditing] = useState(false);
  const [upiText, setUpiText] = useState('');
  const [upiError, setUpiError] = useState('');
  const [upiSaving, setUpiSaving] = useState(false);
  const [upiMessage, setUpiMessage] = useState('');
  const [editConflict, setEditConflict] = useState<{
    action: 'updated' | 'deleted';
    actorId: string | null;
  } | null>(null);
  const [payLine, setPayLine] = useState<{
    fromUserId: string;
    toUserId: string;
  } | null>(null);
  const [payCopyMessage, setPayCopyMessage] = useState('');
  const [confirmLine, setConfirmLine] = useState<{
    fromUserId: string;
    toUserId: string;
  } | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const expensesRef = useRef(expenses);
  expensesRef.current = expenses;
  const collapsingRef = useRef<{ id: string; index: number } | null>(null);
  const collapseTimer = useRef<number | null>(null);
  const ledgerSeq = useRef(0);
  const lastLiveTick = useRef(liveTick);
  const handledLiveSeq = useRef(0);

  useEffect(
    () => () => {
      if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current);
    },
    [],
  );

  const loadLedger = useCallback(
    async (showLoading: boolean) => {
      const seq = ++ledgerSeq.current;
      if (showLoading) {
        setStatus('loading');
        setLoadError('');
      }
      try {
        const [expenseList, balanceList, transferList, paymentList, myUpi] =
          await Promise.all([
            fetchExpenses(group.id),
            fetchBalances(group.id),
            fetchSettleUp(group.id),
            fetchPayments(group.id),
            fetchMyUpi(),
          ]);
        if (seq !== ledgerSeq.current) return;
        // A just-deleted row stays in place for its collapse animation.
        const hold = collapsingRef.current;
        let nextExpenses = expenseList;
        if (hold && !expenseList.some((item) => item.id === hold.id)) {
          const held = expensesRef.current.find((item) => item.id === hold.id);
          if (held) {
            nextExpenses = expenseList.slice();
            nextExpenses.splice(Math.min(hold.index, nextExpenses.length), 0, held);
          }
        }
        setExpenses(nextExpenses);
        setBalances(balanceList);
        setTransfers(transferList);
        setPayments(paymentList);
        setMyUpiId(myUpi);
        setStatus('ready');
      } catch (error) {
        if (seq !== ledgerSeq.current) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
          return;
        }
        // A quiet refresh keeps the old data on screen and does not flash an error.
        if (showLoading) {
          setLoadError(
            error instanceof ApiError ? error.message : 'Something went wrong. Try again.',
          );
          setStatus('error');
        }
      }
    },
    [group.id, onSessionExpired],
  );

  useEffect(() => {
    void loadLedger(true);
  }, [loadLedger]);

  // Live changes, tab visibility and network return all trigger a quiet refetch.
  useEffect(() => {
    if (liveTick === lastLiveTick.current) return;
    lastLiveTick.current = liveTick;
    void loadLedger(false);
  }, [liveTick, loadLedger]);

  // Warn when the expense open in the edit sheet is changed or deleted elsewhere.
  useEffect(() => {
    if (!liveEvent) return;
    if (liveEvent.seq === handledLiveSeq.current) return;
    handledLiveSeq.current = liveEvent.seq;
    if (!editingId) return;
    if (liveEvent.entity !== 'expense' || !liveEvent.expenseId) return;
    if (liveEvent.expenseId !== editingId) return;
    if (liveEvent.actorId && liveEvent.actorId === user.id) return;
    if (liveEvent.action !== 'updated' && liveEvent.action !== 'deleted') return;
    setEditConflict({ action: liveEvent.action, actorId: liveEvent.actorId ?? null });
  }, [liveEvent, editingId, user.id]);

  function memberName(id: string): string {
    return group.members.find((member) => member.id === id)?.name ?? 'Member';
  }

  function colorFor(id: string): string {
    return memberColorFor(id, group.members);
  }

  function resetForm() {
    setFormOpen(false);
    setEditingId(null);
    setEditConflict(null);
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
  }

  function closeForm() {
    if (saving) return;
    resetForm();
  }

  function openAddForm() {
    setEditingId(null);
    setEditConflict(null);
    setFieldErrors({});
    setFormError('');
    setActionError('');
    setFormOpen(true);
  }

  function toggleParticipant(id: string) {
    setParticipantIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function startEdit(expense: Expense) {
    setEditingId(expense.id);
    setEditConflict(null);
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
    const index = expensesRef.current.findIndex((item) => item.id === expense.id);

    setDeletingId(expense.id);
    setActionError('');
    try {
      await deleteExpense(group.id, expense.id);
      setExpandedId((current) => (current === expense.id ? null : current));
      collapsingRef.current = { id: expense.id, index: Math.max(0, index) };
      setCollapsingId(expense.id);
      if (editingId === expense.id) resetForm();
      await loadLedger(false);
      if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current);
      collapseTimer.current = window.setTimeout(() => {
        const held = collapsingRef.current;
        collapseTimer.current = null;
        if (!held) return;
        collapsingRef.current = null;
        setExpenses((list) => list.filter((item) => item.id !== held.id));
        setCollapsingId('');
      }, 320);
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

  function beginEditUpi() {
    setUpiText(myUpiId ?? '');
    setUpiError('');
    setUpiMessage('');
    setUpiEditing(true);
  }

  function cancelUpiEdit() {
    setUpiEditing(false);
    setUpiText('');
    setUpiError('');
  }

  function upiErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
      if (error.status === 400 && error.fields?.upiId) return error.fields.upiId;
      return error.message;
    }
    return 'Something went wrong. Try again.';
  }

  async function handleSaveUpi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (upiSaving) return;
    setUpiError('');
    setUpiMessage('');
    const value = upiText.trim();
    if (value.length === 0) {
      setUpiError('Enter a UPI ID like name@bank.');
      return;
    }
    setUpiSaving(true);
    try {
      const saved = await updateMyUpi(value);
      setMyUpiId(saved);
      setUpiEditing(false);
      setUpiText('');
      setUpiMessage('UPI ID saved.');
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setUpiError(upiErrorMessage(error));
    } finally {
      setUpiSaving(false);
    }
  }

  async function handleRemoveUpi() {
    if (upiSaving) return;
    setUpiError('');
    setUpiMessage('');
    setUpiSaving(true);
    try {
      await updateMyUpi(null);
      setMyUpiId(null);
      setUpiEditing(false);
      setUpiText('');
      setUpiMessage('UPI ID removed.');
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setUpiError(upiErrorMessage(error));
    } finally {
      setUpiSaving(false);
    }
  }

  function openPay(transfer: Transfer) {
    setPayLine({ fromUserId: transfer.fromUserId, toUserId: transfer.toUserId });
    setPayCopyMessage('');
  }

  function closePay() {
    setPayLine(null);
    setPayCopyMessage('');
  }

  async function copyPayText(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setPayCopyMessage(done);
    } catch {
      setPayCopyMessage('Could not copy. Select the text and copy it.');
    }
  }

  function openConfirm(transfer: Transfer) {
    setConfirmLine({ fromUserId: transfer.fromUserId, toUserId: transfer.toUserId });
    setConfirmError('');
  }

  function closeConfirm() {
    if (confirming) return;
    setConfirmLine(null);
    setConfirmError('');
  }

  async function handleConfirmGotIt() {
    if (confirming || !confirmLine) return;
    const transfer = transfers.find(
      (item) =>
        item.fromUserId === confirmLine.fromUserId && item.toUserId === confirmLine.toUserId,
    );
    if (!transfer) {
      setConfirmError('This payment is not pending any more. The list has been refreshed.');
      return;
    }
    setConfirming(true);
    setConfirmError('');
    try {
      await confirmSettlement(group.id, {
        fromUserId: transfer.fromUserId,
        amountPaise: transfer.amountPaise,
      });
      setConfirmLine(null);
      await loadLedger(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setConfirmError(
        error instanceof ApiError ? error.message : 'Something went wrong. Try again.',
      );
      await loadLedger(false);
    } finally {
      setConfirming(false);
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const current = TABS.findIndex((item) => item.id === tab);
    let nextIndex = current;
    if (event.key === 'ArrowRight') nextIndex = (current + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (current - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    else return;
    event.preventDefault();
    const next = TABS[nextIndex]!;
    setTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  const hasExpenses = expenses.length > 0;
  const hasTwoMembers = group.members.length >= 2;
  const payTransfer = payLine
    ? (transfers.find(
        (item) =>
          item.fromUserId === payLine.fromUserId && item.toUserId === payLine.toUserId,
      ) ?? null)
    : null;
  const confirmTransfer = confirmLine
    ? (transfers.find(
        (item) =>
          item.fromUserId === confirmLine.fromUserId &&
          item.toUserId === confirmLine.toUserId,
      ) ?? null)
    : null;
  const conflictActorName =
    editConflict?.actorId && group.members.some((member) => member.id === editConflict.actorId)
      ? memberName(editConflict.actorId)
      : 'Another member';
  const payUpiId = payTransfer?.toUpiId ?? null;
  const payToName = payTransfer ? memberName(payTransfer.toUserId) : '';
  const confirmFromName = confirmTransfer ? memberName(confirmTransfer.fromUserId) : '';
  const checkedMembers = group.members.filter((member) => participantIds.includes(member.id));
  const activeTabIndex = TABS.findIndex((item) => item.id === tab);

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

  const memberOptions: DropdownOption[] = group.members.map((member) => ({
    value: member.id,
    label: `${member.name}${member.id === user.id ? ' (you)' : ''}`,
    icon: <FaceAvatar color={colorFor(member.id)} size="xs" />,
  }));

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
  const balanceTone = status !== 'ready' ? 'even' : myNet > 0 ? 'get' : myNet < 0 ? 'owe' : 'even';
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
  const figureText =
    status === 'ready' ? formatPaise(Math.abs(myNet)) : status === 'error' ? '—' : null;

  let mascotMood: CoinMood = 'wave';
  if (status === 'ready') {
    if (!hasExpenses) mascotMood = 'asleep';
    else if (myNet < 0) mascotMood = 'worried';
    else if (transfers.length === 0) mascotMood = 'celebrating';
  }

  let totalSpend = 0;
  let myShare = 0;
  const paidByMember = new Map<string, number>();
  for (const member of group.members) paidByMember.set(member.id, 0);
  for (const expense of expenses) {
    totalSpend += expense.amountPaise;
    const mine = expense.splits.find((split) => split.userId === user.id);
    if (mine) myShare += mine.sharePaise;
    paidByMember.set(expense.paidBy, (paidByMember.get(expense.paidBy) ?? 0) + expense.amountPaise);
  }
  const paidRows = group.members.map((member) => ({
    member,
    paid: paidByMember.get(member.id) ?? 0,
  }));
  const paidSummary = `Who paid how much: ${
    paidRows
      .filter((row) => row.paid > 0)
      .map((row) => `${row.member.name} ${formatPaise(row.paid)}`)
      .join(', ') || 'no expenses yet'
  }.`;

  function balanceTextFor(net: number): string {
    if (net > 0) return `Gets back ${formatPaise(net)}`;
    if (net < 0) return `Owes ${formatPaise(-net)}`;
    return 'Settled';
  }

  function balanceToneFor(net: number): string {
    if (status !== 'ready') return '';
    if (net > 0) return 'is-get';
    if (net < 0) return 'is-owe';
    return 'is-even';
  }

  return (
    <>
      <div className="hero-stack">
      <header className="group-hero">
        <HeroCoins />
        <div className="group-hero-top">
          <div className="group-hero-id">
            <h1 id="group-title" className="group-hero-title">
              {group.name}
            </h1>
            <p className="group-hero-meta">
              {group.members.length === 1 ? '1 member' : `${group.members.length} members`}
            </p>
          </div>
          <CoinMascot mood={mascotMood} />
        </div>

        <div className={`balance-hero balance-${balanceTone}`}>
          <h2 id="your-balance-title" className="balance-label">
            {balanceLabel}
          </h2>
          <p className="balance-figure money">
            {figureText === null ? (
              <span className="skeleton skeleton-figure" aria-hidden="true" />
            ) : (
              <RollingMoney text={figureText} />
            )}
            <span className="sr-only" aria-live="polite" aria-atomic="true">
              {figureText === null ? 'Loading your balance' : `${balanceLabel}: ${figureText}`}
            </span>
          </p>
        </div>

        <div className="tabbar" role="tablist" aria-label="Group sections">
          <span
            className="tab-pill"
            aria-hidden="true"
            style={{ '--tab-index': activeTabIndex } as CSSProperties}
          />
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`tab-${item.id}`}
              className="tab"
              aria-selected={tab === item.id}
              aria-controls={`panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => setTab(item.id)}
              onKeyDown={handleTabKeyDown}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>
      <HeroWaves />
      </div>

      {tab === 'expenses' && (
        <div
          role="tabpanel"
          id="panel-expenses"
          aria-labelledby="tab-expenses"
          className="tab-panel"
        >
          {status === 'ready' && hasExpenses && (
            <section className="tab-section panel-card spend-card" aria-labelledby="spend-title">
              <h2 id="spend-title" className="sr-only">
                Group spending
              </h2>
              <div className="spend-stats">
                <div className="spend-stat">
                  <span className="spend-label">Total spend</span>
                  <span className="spend-figure money">{formatPaise(totalSpend)}</span>
                </div>
                <div className="spend-stat">
                  <span className="spend-label">My share</span>
                  <span className="spend-figure money">{formatPaise(myShare)}</span>
                </div>
              </div>
              <div className="paid-block">
                <p className="paid-title">Who paid how much</p>
                <div className="paid-bar" role="img" aria-label={paidSummary}>
                  {paidRows
                    .filter((row) => row.paid > 0)
                    .map((row) => (
                      <span
                        key={row.member.id}
                        className="paid-seg"
                        style={{
                          flexGrow: row.paid,
                          background: colorFor(row.member.id),
                        }}
                      />
                    ))}
                </div>
                <ul className="paid-legend">
                  {paidRows.map((row) => (
                    <li key={row.member.id} className="paid-legend-item">
                      <span
                        className="paid-dot"
                        style={{ background: colorFor(row.member.id) }}
                        aria-hidden="true"
                      />
                      <span className="paid-name">
                        {row.member.name}
                        {row.member.id === user.id ? ' (you)' : ''}
                      </span>
                      <span className="paid-amount money">{formatPaise(row.paid)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          <section
            className="tab-section"
            aria-labelledby="expenses-title"
            aria-busy={status === 'loading' || undefined}
          >
            <div className="section-head">
              <h2 id="expenses-title" className="section-title">
                Expenses
              </h2>
            </div>

            {status === 'loading' && (
              <div className="stack-top">
                <SkeletonRows rows={4} label="Loading expenses and balances…" />
              </div>
            )}

            {status === 'error' && (
              <div className="panel-card stack-top">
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
              </div>
            )}

            {status === 'ready' && !hasExpenses && (
              <div className="panel-card empty-state stack-top" role="status">
                <CoinMascot mood="asleep" />
                <p className="empty-title">No expenses yet.</p>
                <p className="empty-note">Tap Add expense to start.</p>
              </div>
            )}

            {status === 'ready' && hasExpenses && (
              <div className="stack-top">
                {actionError && (
                  <p className="form-error" role="alert">
                    {actionError}
                  </p>
                )}
                {expenseGroups.map((expenseGroup) => (
                  <div key={expenseGroup.date} className="date-group">
                    <h3 className="date-heading">{formatExpenseDate(expenseGroup.date)}</h3>
                    <ul className="expense-list">
                      {expenseGroup.items.map((expense) => {
                        const payerColor = colorFor(expense.paidBy);
                        const open = expandedId === expense.id;
                        const detailId = `expense-detail-${expense.id}`;
                        return (
                          <li
                            key={expense.id}
                            className={`expense-item${
                              collapsingId === expense.id ? ' is-collapsing' : ''
                            }`}
                          >
                            <div
                              className={`expense-card${open ? ' is-open' : ''}`}
                              style={{ '--card-color': payerColor } as CSSProperties}
                            >
                              <button
                                type="button"
                                className="expense-toggle"
                                aria-expanded={open}
                                aria-controls={detailId}
                                onClick={() =>
                                  setExpandedId((current) =>
                                    current === expense.id ? null : expense.id,
                                  )
                                }
                              >
                                <FaceAvatar color={payerColor} size="sm" />
                                <span className="expense-card-main">
                                  <span className="expense-card-title">
                                    {expense.description}
                                  </span>
                                  <span className="expense-card-meta">
                                    <span>
                                      {memberName(expense.paidBy)}
                                      {expense.paidBy === user.id ? ' (you)' : ''} paid
                                    </span>
                                    <span className="expense-card-faces" aria-hidden="true">
                                      {expense.splits.slice(0, 4).map((split) => (
                                        <FaceAvatar
                                          key={split.userId}
                                          color={colorFor(split.userId)}
                                          size="xs"
                                        />
                                      ))}
                                    </span>
                                  </span>
                                </span>
                                <span className="expense-card-side">
                                  <span className="expense-card-amount money">
                                    {formatPaise(expense.amountPaise)}
                                  </span>
                                  <Chevron />
                                </span>
                              </button>

                              {open && (
                                <div className="expense-detail" id={detailId}>
                                  <p className="expense-detail-title">Who owes what</p>
                                  <ul className="expense-split-list">
                                    {expense.splits.map((split) => (
                                      <li key={split.userId} className="expense-split-row">
                                        <FaceAvatar
                                          color={colorFor(split.userId)}
                                          size="xs"
                                        />
                                        <span className="expense-split-name">
                                          {memberName(split.userId)}
                                          {split.userId === user.id ? ' (you)' : ''}
                                        </span>
                                        <span className="expense-split-share money">
                                          {formatPaise(split.sharePaise)}
                                          {expense.splitMethod === 'percentage' &&
                                          split.percentBp !== null
                                            ? ` · ${formatBasisPoints(split.percentBp)}`
                                            : ''}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                  <p className="expense-card-meta">
                                    {splitLabel(expense.splitMethod)} ·{' '}
                                    {formatExpenseDate(expense.expenseDate)}
                                  </p>
                                  <div className="expense-actions">
                                    <button
                                      type="button"
                                      className="text-button"
                                      onClick={() => startEdit(expense)}
                                      disabled={saving || deletingId === expense.id}
                                      aria-label={`Edit ${expense.description}`}
                                    >
                                      Edit
                                    </button>
                                    <HoldToDelete
                                      description={expense.description}
                                      busy={deletingId === expense.id}
                                      disabled={saving}
                                      onConfirm={() => void handleDelete(expense)}
                                    />
                                  </div>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                <div className="list-end">
                  <CoinMascot mood="wave" />
                  <p className="list-end-line">That's the whole list. All caught up.</p>
                </div>
              </div>
            )}
          </section>

          <aside
            className="tab-section panel-card expenses-aside"
            aria-labelledby="aside-balances-title"
          >
            <h2 id="aside-balances-title" className="section-title">
              Balances
            </h2>
            {status === 'ready' ? (
              <ul className="member-list" aria-label="Balance for each member">
                {group.members.map((member) => {
                  const balance = balances.find((item) => item.userId === member.id);
                  const net = balance?.netPaise ?? 0;
                  return (
                    <li key={member.id} className="member-row">
                      <FaceAvatar color={colorFor(member.id)} size="md" />
                      <span className="member-identity">
                        <span className="member-name">
                          {member.name}
                          {member.id === user.id ? ' (you)' : ''}
                        </span>
                      </span>
                      <span className={`balance-amount ${balanceToneFor(net)}`}>
                        {balanceTextFor(net)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="stack-top">
                <SkeletonRows rows={3} label="Loading balances…" />
              </div>
            )}
          </aside>
        </div>
      )}

      {tab === 'settle' && (
        <div
          role="tabpanel"
          id="panel-settle"
          aria-labelledby="tab-settle"
          className="tab-panel"
        >
          <section
            className="tab-section settle-section"
            aria-labelledby="settle-up-title"
            aria-busy={status === 'loading' || undefined}
          >
            <div className="section-head">
              <h2 id="settle-up-title" className="section-title">
                Settle up
              </h2>
            </div>
            {status === 'loading' && (
              <div className="stack-top">
                <SkeletonRows rows={2} label="Loading the settle-up list…" />
              </div>
            )}
            {status === 'error' && (
              <p className="empty-note stack-top">Could not load the settle-up list.</p>
            )}
            {status === 'ready' && transfers.length === 0 && (
              <div className="panel-card settled-stamp stack-top" role="status">
                <CoinMascot mood="celebrating" />
                <DrawnCheck />
                <p className="settled-text">All settled up.</p>
              </div>
            )}
            {status === 'ready' && transfers.length > 0 && (
              <>
                <div className="receipt-wrap">
                <div className="settle-receipt">
                <ul className="receipt-list">
                  {transfers.map((transfer, index) => (
                    <li
                      key={`${transfer.fromUserId}-${transfer.toUserId}-${index}`}
                      className="receipt-row"
                    >
                      <p className="sr-only">
                        {memberName(transfer.fromUserId)} pays {memberName(transfer.toUserId)}{' '}
                        {formatPaise(transfer.amountPaise)}
                      </p>
                      <div className="receipt-transfer" aria-hidden="true">
                        <span className="receipt-person">
                          <FaceAvatar color={colorFor(transfer.fromUserId)} size="md" />
                          <span className="receipt-name">
                            {memberName(transfer.fromUserId)}
                          </span>
                        </span>
                        <ArrowRight />
                        <span className="receipt-amount money">
                          {formatPaise(transfer.amountPaise)}
                        </span>
                        <ArrowRight />
                        <span className="receipt-person">
                          <FaceAvatar color={colorFor(transfer.toUserId)} size="md" />
                          <span className="receipt-name">
                            {memberName(transfer.toUserId)}
                          </span>
                        </span>
                      </div>
                      <div className="receipt-actions">
                        {transfer.toUserId !== user.id && (
                          <button
                            type="button"
                            className="button-primary button-small receipt-pay"
                            onClick={() => openPay(transfer)}
                            disabled={saving || confirming || recordingPayment}
                            aria-label={`Pay ${memberName(transfer.toUserId)} ${formatPaise(transfer.amountPaise)}`}
                          >
                            Pay
                          </button>
                        )}
                        {transfer.toUserId === user.id && (
                          <button
                            type="button"
                            className="button-primary button-small receipt-got"
                            onClick={() => openConfirm(transfer)}
                            disabled={saving || confirming || recordingPayment}
                            aria-label={`Got it from ${memberName(transfer.fromUserId)} for ${formatPaise(transfer.amountPaise)}`}
                          >
                            Got it
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-button receipt-use"
                          onClick={() => prefillPayment(transfer)}
                          disabled={!hasTwoMembers || recordingPayment || saving}
                          aria-label={`Use payment from ${memberName(transfer.fromUserId)} to ${memberName(transfer.toUserId)}`}
                        >
                          Use this payment
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                </div>
                </div>
                <div className="list-end">
                  <CoinMascot mood="wave" />
                  <p className="list-end-line">Pay these and you are all even.</p>
                </div>
              </>
            )}
          </section>

          <section
            className="tab-section panel-card"
            aria-labelledby="payments-title"
            aria-busy={status === 'loading' || undefined}
          >
            <h2 id="payments-title" className="section-title">
              Payments
            </h2>
            {status === 'loading' && (
              <SkeletonRows rows={2} label="Loading payments…" />
            )}
            {status !== 'loading' && !hasTwoMembers && (
              <p className="empty-note">Add another member to record a payment.</p>
            )}
            {status !== 'loading' && hasTwoMembers && (
              <form className="payment-form" onSubmit={handleRecordPayment} noValidate>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="payment-from">From</label>
                    <Dropdown
                      id="payment-from"
                      value={paymentFrom}
                      options={memberOptions}
                      onChange={(nextFrom) => {
                        setPaymentFrom(nextFrom);
                        if (paymentTo === nextFrom) setPaymentTo(defaultPaymentTo(nextFrom));
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="payment-to">To</label>
                    <Dropdown
                      id="payment-to"
                      value={paymentTo}
                      options={memberOptions}
                      onChange={setPaymentTo}
                    />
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
                  <button
                    type="submit"
                    className="button-primary"
                    disabled={recordingPayment}
                    aria-busy={recordingPayment || undefined}
                  >
                    {recordingPayment && <ButtonProgress />}
                    <span className="button-label">
                      {recordingPayment ? 'Recording…' : 'Record payment'}
                    </span>
                  </button>
                </div>
              </form>
            )}

            <h3 className="subheading">Payment history</h3>
            {status === 'ready' && payments.length === 0 && (
              <div className="list-end list-end-snug">
                <CoinMascot mood="asleep" />
                <p className="list-end-line">No payments recorded yet.</p>
              </div>
            )}
            {status === 'ready' && payments.length > 0 && (
              <>
              <ul className="payment-list">
                {payments.map((payment) => (
                  <li key={payment.id} className="payment-row">
                    <div className="payment-line">
                      <FaceAvatar color={colorFor(payment.fromUserId)} size="xs" />
                      <span>
                        {memberName(payment.fromUserId)} paid {memberName(payment.toUserId)}
                      </span>
                      <FaceAvatar color={colorFor(payment.toUserId)} size="xs" />
                      <span className="payment-amount money">
                        {formatPaise(payment.amountPaise)}
                      </span>
                    </div>
                    <p className="row-meta">
                      Recorded by {memberName(payment.recordedBy)}
                      {payment.recordedBy === user.id ? ' (you)' : ''} ·{' '}
                      {formatDateTime(payment.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="list-end">
                <CoinMascot mood="wave" />
                <p className="list-end-line">That's all the payments.</p>
              </div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'members' && (
        <div
          role="tabpanel"
          id="panel-members"
          aria-labelledby="tab-members"
          className="tab-panel"
        >
          <section
            className="tab-section panel-card"
            aria-labelledby="members-title"
            aria-busy={status === 'loading' || undefined}
          >
            <h2 id="members-title" className="section-title">
              Members
            </h2>
            <ul className="member-list" aria-label="Balance for each member">
              {group.members.map((member) => {
                const balance = balances.find((item) => item.userId === member.id);
                const net = balance?.netPaise ?? 0;
                return (
                  <li key={member.id} className="member-row">
                    <FaceAvatar color={colorFor(member.id)} size="md" />
                    <span className="member-identity">
                      <span className="member-name">
                        {member.name}
                        {member.id === user.id ? ' (you)' : ''}
                      </span>
                      <span className="member-email">{member.email}</span>
                    </span>
                    <span className={`balance-amount ${balanceToneFor(net)}`}>
                      {status === 'loading'
                        ? '…'
                        : status === 'error'
                          ? '—'
                          : balanceTextFor(net)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="tab-section panel-card" aria-labelledby="your-upi-title">
            <div className="section-head">
              <h2 id="your-upi-title" className="section-title">
                Your UPI ID
              </h2>
            </div>
            {!upiEditing ? (
              myUpiId ? (
                <>
                  <p className="upi-current">
                    <span className="upi-current-label">UPI ID</span>
                    <span className="upi-value">{myUpiId}</span>
                  </p>
                  <div className="upi-actions">
                    <button
                      type="button"
                      className="button-secondary button-small"
                      onClick={beginEditUpi}
                      disabled={upiSaving}
                    >
                      Edit UPI ID
                    </button>
                    <button
                      type="button"
                      className="text-button text-danger"
                      onClick={() => void handleRemoveUpi()}
                      disabled={upiSaving}
                    >
                      {upiSaving ? 'Removing…' : 'Remove UPI ID'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="empty-note">
                    No UPI ID added yet. Add one so people in your groups can pay you with a QR
                    code.
                  </p>
                  <div className="upi-actions">
                    <button
                      type="button"
                      className="button-primary button-small"
                      onClick={beginEditUpi}
                      disabled={upiSaving}
                    >
                      Add UPI ID
                    </button>
                  </div>
                </>
              )
            ) : (
              <form className="upi-form" onSubmit={handleSaveUpi} noValidate>
                <div className="field">
                  <label htmlFor="upi-id">Your UPI ID</label>
                  <input
                    id="upi-id"
                    type="text"
                    autoComplete="off"
                    placeholder="name@bank"
                    value={upiText}
                    onChange={(event) => setUpiText(event.target.value)}
                    aria-invalid={Boolean(upiError)}
                    aria-describedby={upiError ? 'upi-id-error' : 'upi-id-hint'}
                  />
                  {upiError ? (
                    <p id="upi-id-error" className="field-error">
                      {upiError}
                    </p>
                  ) : (
                    <p id="upi-id-hint" className="field-hint">
                      Like name@bank. People who share a group with you can see it on settle-up
                      lines.
                    </p>
                  )}
                </div>
                <div className="form-actions">
                  <button
                    type="submit"
                    className="button-primary button-small"
                    disabled={upiSaving}
                    aria-busy={upiSaving || undefined}
                  >
                    {upiSaving && <ButtonProgress />}
                    <span className="button-label">
                      {upiSaving ? 'Saving…' : 'Save UPI ID'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="button-secondary button-small"
                    onClick={cancelUpiEdit}
                    disabled={upiSaving}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {!upiEditing && upiError && (
              <p className="field-error upi-message" role="alert">
                {upiError}
              </p>
            )}
            {upiMessage && (
              <p className="field-hint upi-message" role="status">
                {upiMessage}
              </p>
            )}
          </section>
          {inviteSection}
        </div>
      )}

      {tab === 'expenses' && status === 'ready' && (
        <div className="add-dock">
          <button
            type="button"
            id="add-expense-button"
            className={`add-action${formOpen ? ' is-open' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={formOpen}
            onClick={openAddForm}
          >
            <span className="add-action-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">
                <path
                  d="M12 4v16M4 12h16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="add-action-label">Add expense</span>
          </button>
        </div>
      )}

      <Sheet
        open={formOpen}
        titleId="expense-form-title"
        title={editingId ? 'Edit expense' : 'New expense'}
        onClose={closeForm}
        closeDisabled={saving}
        initialFocusId="expense-description"
        fallbackFocusId="add-expense-button"
      >
                <form className="sheet-form" onSubmit={handleSubmit} noValidate>
          {editConflict && (
            <p className="conflict-warning" role="alert">
              {editConflict.action === 'deleted'
                ? `${conflictActorName} deleted this expense while you were editing. Close this form to see the latest list.`
                : `${conflictActorName} changed this expense while you were editing. Saving will replace their changes. Close the form to see the latest.`}
            </p>
          )}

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
                  Up to ₹1,00,00,000.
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
              <Dropdown
                id="expense-paid-by"
                value={paidBy}
                options={memberOptions}
                onChange={setPaidBy}
                invalid={Boolean(fieldErrors.paidBy)}
                describedBy={fieldErrors.paidBy ? 'expense-paid-by-error' : undefined}
              />
              {fieldErrors.paidBy && (
                <p id="expense-paid-by-error" className="field-error">
                  {fieldErrors.paidBy}
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="expense-split-method">Split method</label>
              <Dropdown
                id="expense-split-method"
                value={splitMethod}
                options={SPLIT_METHOD_OPTIONS}
                onChange={(next) => {
                  setSplitMethod(next as SplitMethod);
                  setFieldErrors({});
                }}
                invalid={Boolean(fieldErrors.splitMethod)}
                describedBy={
                  fieldErrors.splitMethod ? 'expense-split-method-error' : undefined
                }
              />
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
                  <FaceAvatar color={colorFor(member.id)} size="xs" />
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
                              setPercentTexts((current) => ({ ...current, [member.id]: value }));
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
                ? 'Each ticked person pays the same share.'
                : splitMethod === 'exact'
                  ? 'Amounts must add up to the total.'
                  : 'Percentages must add up to 100.'}
            </p>
          </fieldset>

          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <div className="form-actions sheet-actions">
            <button
              type="submit"
              className="button-primary"
              disabled={saving}
              aria-busy={saving || undefined}
            >
              {saving && <ButtonProgress />}
              <span className="button-label">
                {saving
                  ? editingId
                    ? 'Saving…'
                    : 'Adding…'
                  : editingId
                    ? 'Save changes'
                    : 'Add expense'}
              </span>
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
      </Sheet>

      <Sheet
        open={payLine !== null}
        titleId="pay-sheet-title"
        title={payTransfer ? `Pay ${payToName}` : 'Pay'}
        onClose={closePay}
      >
        {payTransfer ? (
          <div className="pay-sheet">
            <div className="pay-head">
              <FaceAvatar color={colorFor(payTransfer.toUserId)} size="md" />
              <div className="pay-who">
                <p className="pay-name">
                  {payToName}
                  {payTransfer.toUserId === user.id ? ' (you)' : ''}
                </p>
                <p className="pay-amount money">{formatPaise(payTransfer.amountPaise)}</p>
              </div>
            </div>
            {payUpiId ? (
              <>
                <div className="pay-upi-block">
                  <p className="pay-upi-label">UPI ID</p>
                  <p className="pay-upi-id">{payUpiId}</p>
                </div>
                <div className="pay-actions">
                  <button
                    type="button"
                    className="button-secondary button-small"
                    onClick={() => void copyPayText(payUpiId, 'UPI ID copied.')}
                  >
                    Copy UPI ID
                  </button>
                  <button
                    type="button"
                    className="button-secondary button-small"
                    onClick={() =>
                      void copyPayText(
                        paiseToRupeeInput(payTransfer.amountPaise),
                        'Amount copied.',
                      )
                    }
                  >
                    Copy amount
                  </button>
                </div>
                {payCopyMessage && (
                  <p className="field-hint pay-copy-status" role="status">
                    {payCopyMessage}
                  </p>
                )}
                <div className="pay-qr-card">
                  <QrCode
                    value={buildUpiUri({
                      upiId: payUpiId,
                      name: payToName,
                      amountPaise: payTransfer.amountPaise,
                    })}
                    label={`QR code to pay ${payToName} ${formatPaise(payTransfer.amountPaise)}`}
                  />
                </div>
                <p className="field-hint pay-hint">
                  Scan this QR code in a UPI app. It fills in the UPI ID and amount.
                </p>
              </>
            ) : (
              <p className="empty-note pay-missing">
                {payToName} has not added a UPI ID yet. Ask them to add one in the Members
                tab, or use Record payment for cash or a bank transfer.
              </p>
            )}
          </div>
        ) : (
          <p className="empty-note" role="status">
            This line is not in the settle-up list any more. Balances may have changed.
          </p>
        )}
      </Sheet>

      <Sheet
        open={confirmLine !== null}
        titleId="confirm-got-title"
        title="Confirm you got the money"
        onClose={closeConfirm}
        closeDisabled={confirming}
      >
        {confirmTransfer ? (
          <div className="confirm-sheet">
            <p className="confirm-lead">
              <strong>{confirmFromName}</strong> owes you{' '}
              <strong className="money">{formatPaise(confirmTransfer.amountPaise)}</strong>.
            </p>
            <p className="field-hint">
              Only confirm after you see the money in your account. This records the payment
              for everyone in the group.
            </p>
            {confirmError && (
              <p className="form-error" role="alert">
                {confirmError}
              </p>
            )}
            <div className="form-actions sheet-actions">
              <button
                type="button"
                className="button-primary"
                onClick={() => void handleConfirmGotIt()}
                disabled={confirming}
                aria-busy={confirming || undefined}
              >
                {confirming && <ButtonProgress />}
                <span className="button-label">
                  {confirming ? 'Recording…' : 'Yes, I got it'}
                </span>
              </button>
              <button
                type="button"
                className="button-secondary"
                onClick={closeConfirm}
                disabled={confirming}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="confirm-sheet">
            {confirmError && (
              <p className="form-error" role="alert">
                {confirmError}
              </p>
            )}
            <p className="empty-note" role="status">
              This payment is not pending any more. The list has been refreshed.
            </p>
          </div>
        )}
      </Sheet>
    </>
  );
}
