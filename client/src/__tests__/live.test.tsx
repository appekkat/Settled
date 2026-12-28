import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GroupPage } from '../pages/GroupPage';
import { useGroupLive } from '../live';
import type {
  Expense,
  GroupDetails,
  LiveChangeEvent,
  Transfer,
  User,
} from '../api';
import { ThemeProvider } from '../theme';

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const api = vi.hoisted(() => ({
  fetchCurrentUser: vi.fn(),
  fetchGroups: vi.fn(),
  createGroup: vi.fn(),
  fetchGroup: vi.fn(),
  fetchActiveInvites: vi.fn(),
  createInvite: vi.fn(),
  revokeInvite: vi.fn(),
  fetchInvitePreview: vi.fn(),
  acceptInvite: vi.fn(),
  fetchExpenses: vi.fn(),
  createExpense: vi.fn(),
  updateExpense: vi.fn(),
  deleteExpense: vi.fn(),
  fetchBalances: vi.fn(),
  fetchSettleUp: vi.fn(),
  fetchPayments: vi.fn(),
  recordPayment: vi.fn(),
  confirmSettlement: vi.fn(),
  fetchMyUpi: vi.fn(),
  updateMyUpi: vi.fn(),
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, ...api };
});

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readyState: number = FakeEventSource.OPEN;
  closed = false;
  onerror: ((event: Event) => void) | null = null;
  private readonly listeners = new Map<string, Set<(event: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    const set = this.listeners.get(type) ?? new Set<(event: Event) => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(type: string, data = ''): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener({ type, data } as MessageEvent);
    }
  }

  fail(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.(new Event('error'));
  }
}

const asha: User = { id: 'u-asha', email: 'asha@example.com', name: 'Asha Rao' };
const ben: User = { id: 'u-ben', email: 'ben@example.com', name: 'Ben Roy' };

const groupDetails: GroupDetails = {
  id: 'g-1',
  name: 'Goa Trip',
  createdAt: '2026-01-01T00:00:00.000Z',
  members: [
    { id: asha.id, name: asha.name, email: asha.email, joinedAt: '2026-01-01T00:00:00.000Z' },
    { id: ben.id, name: ben.name, email: ben.email, joinedAt: '2026-01-02T00:00:00.000Z' },
  ],
};

const baseExpense: Expense = {
  id: 'e-1',
  groupId: 'g-1',
  description: 'Beach lunch',
  amountPaise: 900,
  expenseDate: '2026-12-24',
  splitMethod: 'equal',
  paidBy: asha.id,
  createdBy: asha.id,
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z',
  splits: [
    { userId: asha.id, sharePaise: 450, percentBp: null },
    { userId: ben.id, sharePaise: 450, percentBp: null },
  ],
};

function mockGroupApi(
  expenses: Expense[] = [baseExpense],
  transfers: Transfer[] = [
    { fromUserId: ben.id, toUserId: asha.id, amountPaise: 450, toUpiId: null },
  ],
) {
  api.fetchGroup.mockResolvedValue(groupDetails);
  api.fetchActiveInvites.mockResolvedValue([]);
  api.fetchExpenses.mockResolvedValue(expenses);
  api.fetchBalances.mockResolvedValue([
    { userId: asha.id, netPaise: 450 },
    { userId: ben.id, netPaise: -450 },
  ]);
  api.fetchSettleUp.mockResolvedValue(transfers);
  api.fetchPayments.mockResolvedValue([]);
  api.fetchMyUpi.mockResolvedValue(null);
}

beforeEach(() => {
  vi.clearAllMocks();
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  api.fetchCurrentUser.mockResolvedValue(asha);
  mockGroupApi();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface HarnessProps {
  groupId: string;
  onChange: (event: LiveChangeEvent) => void;
  onRefresh: () => void;
  onSessionExpired: () => void;
}

function HookHarness({ groupId, onChange, onRefresh, onSessionExpired }: HarnessProps) {
  useGroupLive({ groupId, onChange, onRefresh, onSessionExpired });
  return null;
}

function renderGroup(onSessionExpired: () => void = vi.fn()) {
  return render(
    <ThemeProvider>
      <GroupPage
        user={asha}
        groupId="g-1"
        navigate={vi.fn()}
        onLoggedOut={vi.fn()}
        onSessionExpired={onSessionExpired}
      />
    </ThemeProvider>,
  );
}

describe('Live events hook', () => {
  it('uses one stream per group, passes changes, refreshes on tab wake and network return', () => {
    const onChange = vi.fn();
    const onRefresh = vi.fn();
    const onSessionExpired = vi.fn();
    const view = render(
      <HookHarness
        groupId="g-1"
        onChange={onChange}
        onRefresh={onRefresh}
        onSessionExpired={onSessionExpired}
      />,
    );

    expect(FakeEventSource.instances).toHaveLength(1);
    const first = FakeEventSource.instances[0]!;
    expect(first.url).toBe('/api/groups/g-1/events');
    expect(first.closed).toBe(false);

    act(() => {
      first.emit(
        'change',
        JSON.stringify({
          groupId: 'g-1',
          entity: 'expense',
          action: 'updated',
          expenseId: 'e-1',
          actorId: ben.id,
        }),
      );
    });
    expect(onChange).toHaveBeenCalledWith({
      groupId: 'g-1',
      entity: 'expense',
      action: 'updated',
      expenseId: 'e-1',
      actorId: ben.id,
    });

    // A malformed signal is ignored.
    act(() => first.emit('change', 'not json'));
    expect(onChange).toHaveBeenCalledTimes(1);

    // The network returns: refetch and reconnect.
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(first.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);

    // The tab becomes visible: refetch, and keep the open stream.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.instances).toHaveLength(2);

    // Session expiry closes the stream and signs out.
    const second = FakeEventSource.instances[1]!;
    act(() => second.emit('expired', '{}'));
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(second.closed).toBe(true);

    view.unmount();
  });

  it('closes the stream on unmount', () => {
    const view = render(
      <HookHarness
        groupId="g-1"
        onChange={vi.fn()}
        onRefresh={vi.fn()}
        onSessionExpired={vi.fn()}
      />,
    );
    const source = FakeEventSource.instances[0]!;
    view.unmount();
    expect(source.closed).toBe(true);
  });

  it('reconnects with backoff and signs out when the session is gone', async () => {
    vi.useFakeTimers();
    const onSessionExpired = vi.fn();
    render(
      <HookHarness
        groupId="g-1"
        onChange={vi.fn()}
        onRefresh={vi.fn()}
        onSessionExpired={onSessionExpired}
      />,
    );
    expect(FakeEventSource.instances).toHaveLength(1);
    const first = FakeEventSource.instances[0]!;

    // Network error while the session is still valid: retry after 1 second.
    api.fetchCurrentUser.mockResolvedValueOnce(asha);
    act(() => first.fail());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.fetchCurrentUser).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.instances).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(FakeEventSource.instances).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(FakeEventSource.instances).toHaveLength(2);

    // The session is gone (another tab logged out): sign out, no more retries.
    const second = FakeEventSource.instances[1]!;
    api.fetchCurrentUser.mockResolvedValueOnce(null);
    act(() => second.fail());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });
});

describe('Group page live updates', () => {
  it('opens one group stream for the page', async () => {
    renderGroup();
    await waitFor(() => {
      expect(document.getElementById('add-expense-button')).not.toBeNull();
    });
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(FakeEventSource.instances[0]!.url).toBe('/api/groups/g-1/events');
  });

  it('refetches quietly when the tab becomes visible or the network returns', async () => {
    renderGroup();
    await waitFor(() => {
      expect(document.getElementById('add-expense-button')).not.toBeNull();
    });
    expect(api.fetchGroup).toHaveBeenCalledTimes(1);
    expect(api.fetchExpenses).toHaveBeenCalledTimes(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => {
      expect(api.fetchGroup.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(api.fetchExpenses.mock.calls.length).toBeGreaterThanOrEqual(2);
    });

    const groupCalls = api.fetchGroup.mock.calls.length;
    const expenseCalls = api.fetchExpenses.mock.calls.length;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => {
      expect(api.fetchGroup.mock.calls.length).toBeGreaterThanOrEqual(groupCalls + 1);
      expect(api.fetchExpenses.mock.calls.length).toBeGreaterThanOrEqual(expenseCalls + 1);
    });
  });

  it('updates quietly and warns when the expense being edited changes or is deleted elsewhere', async () => {
    const { unmount } = renderGroup();
    await waitFor(() => {
      expect(document.getElementById('add-expense-button')).not.toBeNull();
    });
    const source = FakeEventSource.instances[0]!;

    // Open the expense, then the edit sheet.
    fireEvent.click(screen.getByRole('button', { name: /Beach lunch/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Beach lunch' }));
    await waitFor(() => {
      expect(document.getElementById('expense-description')).not.toBeNull();
    });
    const description = document.getElementById('expense-description') as HTMLInputElement;
    await waitFor(() => {
      expect(document.activeElement).toBe(description);
    });

    // The user is in the middle of typing.
    description.focus();
    fireEvent.change(description, { target: { value: 'My own edit' } });
    expect(description.value).toBe('My own edit');
    expect(document.activeElement).toBe(description);

    // Another member edits the same expense while the sheet is open.
    const updatedExpense: Expense = {
      ...baseExpense,
      description: 'Beach lunch edited elsewhere',
      amountPaise: 1000,
      updatedAt: '2026-12-28T01:00:00.000Z',
    };
    api.fetchExpenses.mockResolvedValue([updatedExpense]);
    act(() => {
      source.emit(
        'change',
        JSON.stringify({
          groupId: 'g-1',
          entity: 'expense',
          action: 'updated',
          expenseId: 'e-1',
          actorId: ben.id,
        }),
      );
    });

    await waitFor(() => {
      expect(
        screen.getByText(
          'Ben Roy changed this expense while you were editing. Saving will replace their changes. Close the form to see the latest.',
        ),
      ).toBeTruthy();
    });

    // The list updated quietly: no loading message, no tab change, form and focus kept.
    await waitFor(() => {
      expect(screen.getByText('Beach lunch edited elsewhere')).toBeTruthy();
    });
    expect(screen.queryByText(/Loading expenses and balances/)).toBeNull();
    expect(screen.getByRole('tab', { name: 'Expenses' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(description.value).toBe('My own edit');
    expect(document.activeElement).toBe(description);
    expect(api.fetchGroup.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Another member deletes the expense while the sheet is open.
    api.fetchExpenses.mockResolvedValue([]);
    act(() => {
      source.emit(
        'change',
        JSON.stringify({
          groupId: 'g-1',
          entity: 'expense',
          action: 'deleted',
          expenseId: 'e-1',
          actorId: ben.id,
        }),
      );
    });
    await waitFor(() => {
      expect(
        screen.getByText(
          'Ben Roy deleted this expense while you were editing. Close this form to see the latest list.',
        ),
      ).toBeTruthy();
    });
    expect(description.value).toBe('My own edit');
    expect(document.activeElement).toBe(description);

    unmount();
    expect(source.closed).toBe(true);
  });

  it('signs out when the server says the session expired', async () => {
    const onSessionExpired = vi.fn();
    renderGroup(onSessionExpired);
    await waitFor(() => {
      expect(document.getElementById('add-expense-button')).not.toBeNull();
    });
    const source = FakeEventSource.instances[0]!;
    act(() => source.emit('expired', '{}'));
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(source.closed).toBe(true);
  });
});
