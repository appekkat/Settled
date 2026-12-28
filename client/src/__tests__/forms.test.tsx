import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Dropdown, type DropdownOption } from '../components/Dropdown';
import { ExpensesPanel } from '../components/ExpensesPanel';
import { GroupsPage } from '../pages/GroupsPage';
import { LoginPage } from '../pages/LoginPage';
import { SignupPage } from '../pages/SignupPage';
import type { GroupDetails, User } from '../api';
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
  login: vi.fn(),
  signup: vi.fn(),
  logout: vi.fn(),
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

const asha: User = { id: 'u-asha', email: 'asha@example.com', name: 'Asha Rao' };
const ben = { id: 'u-ben', name: 'Ben Roy', email: 'ben@example.com', joinedAt: '2026-01-02T00:00:00.000Z' };

const group: GroupDetails = {
  id: 'g-1',
  name: 'Goa Trip',
  createdAt: '2026-01-01T00:00:00.000Z',
  members: [
    { id: asha.id, name: asha.name, email: asha.email, joinedAt: '2026-01-01T00:00:00.000Z' },
    ben,
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchGroups.mockResolvedValue([]);
  api.fetchExpenses.mockResolvedValue([]);
  api.fetchBalances.mockResolvedValue([
    { userId: asha.id, netPaise: 0 },
    { userId: ben.id, netPaise: 0 },
  ]);
  api.fetchSettleUp.mockResolvedValue([]);
  api.fetchPayments.mockResolvedValue([]);
  api.fetchMyUpi.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
});

/** Types one character at a time through React state, like a real keyboard. */
function typeFullValue(element: HTMLElement, text: string) {
  const input = element as HTMLInputElement;
  input.focus();
  expect(document.activeElement).toBe(input);
  let value = input.value;
  for (const char of text) {
    value += char;
    fireEvent.change(input, { target: { value } });
    expect(input.value).toBe(value);
    expect(document.activeElement).toBe(input);
  }
  expect(input.value).toBe(text);
}

function press(element: HTMLElement, key: string) {
  fireEvent.keyDown(element, { key });
}

async function renderExpensesReady() {
  render(
    <ExpensesPanel
      user={asha}
      group={group}
      onSessionExpired={vi.fn()}
      inviteSection={null}
    />,
  );
  await waitFor(() => {
    expect(document.getElementById('add-expense-button')).not.toBeNull();
  });
}

async function openExpenseSheet() {
  const addButton = document.getElementById('add-expense-button')!;
  addButton.focus();
  fireEvent.click(addButton);
  await waitFor(() => {
    expect(document.getElementById('expense-description')).not.toBeNull();
  });
  await waitFor(() => {
    expect(document.activeElement).toBe(document.getElementById('expense-description'));
  });
}

describe('Every form keeps focus and the full typed value in each field', () => {
  it('sign-in fields', () => {
    render(
      <ThemeProvider>
        <LoginPage onAuthenticated={vi.fn()} navigate={vi.fn()} />
      </ThemeProvider>,
    );
    typeFullValue(document.getElementById('login-email')!, 'asha@example.com');
    typeFullValue(document.getElementById('login-password')!, 'SettledPass123!');
  });

  it('sign-up fields', () => {
    render(
      <ThemeProvider>
        <SignupPage onAuthenticated={vi.fn()} navigate={vi.fn()} />
      </ThemeProvider>,
    );
    typeFullValue(document.getElementById('signup-name')!, 'Asha Rao');
    typeFullValue(document.getElementById('signup-email')!, 'asha@example.com');
    typeFullValue(document.getElementById('signup-password')!, 'SettledPass123!');
  });

  it('create group field', async () => {
    render(
      <ThemeProvider>
        <GroupsPage
          user={asha}
          navigate={vi.fn()}
          onLoggedOut={vi.fn()}
          onSessionExpired={vi.fn()}
        />
      </ThemeProvider>,
    );
    const createButton = await screen.findByRole('button', { name: 'Create a group' });
    fireEvent.click(createButton);
    await waitFor(() => {
      expect(document.getElementById('group-name')).not.toBeNull();
    });
    typeFullValue(document.getElementById('group-name')!, 'Goa Trip 2026');
  });

  it('expense sheet text fields keep focus on every keystroke', async () => {
    await renderExpensesReady();
    await openExpenseSheet();

    typeFullValue(document.getElementById('expense-description')!, 'Dinner at the beach shack');
    typeFullValue(document.getElementById('expense-amount')!, '1250.50');

    const date = document.getElementById('expense-date') as HTMLInputElement;
    date.focus();
    fireEvent.change(date, { target: { value: '2026-12-24' } });
    expect(date.value).toBe('2026-12-24');
    expect(document.activeElement).toBe(date);
  });

  it('expense sheet dropdowns and share fields', async () => {
    await renderExpensesReady();
    await openExpenseSheet();

    // Paid by: type a name, then press Enter.
    const paidBy = document.getElementById('expense-paid-by')!;
    paidBy.focus();
    press(paidBy, 'b');
    press(paidBy, 'e');
    press(paidBy, 'n');
    await waitFor(() => {
      expect(paidBy.getAttribute('aria-expanded')).toBe('true');
    });
    press(paidBy, 'Enter');
    await waitFor(() => {
      expect(paidBy.textContent).toContain('Ben Roy');
    });
    expect(document.activeElement).toBe(paidBy);

    // Split method: choose Exact amounts, then type each share.
    const split = document.getElementById('expense-split-method')!;
    fireEvent.click(split);
    fireEvent.click(await screen.findByRole('option', { name: 'Exact amounts' }));
    await waitFor(() => {
      expect(document.getElementById('share-u-asha')).not.toBeNull();
    });
    typeFullValue(document.getElementById('share-u-asha')!, '500');
    typeFullValue(document.getElementById('share-u-ben')!, '750.50');

    // Split method: choose Percentages, then type each percent.
    fireEvent.click(split);
    fireEvent.click(await screen.findByRole('option', { name: 'Percentages' }));
    await waitFor(() => {
      expect(split.textContent).toContain('Percentages');
    });
    typeFullValue(document.getElementById('share-u-asha')!, '40');
    typeFullValue(document.getElementById('share-u-ben')!, '60');
  });

  it('payment form dropdowns and amount field', async () => {
    await renderExpensesReady();
    fireEvent.click(document.getElementById('tab-settle')!);
    await waitFor(() => {
      expect(document.getElementById('payment-from')).not.toBeNull();
    });

    const from = document.getElementById('payment-from')!;
    from.focus();
    press(from, 'ArrowDown');
    await waitFor(() => {
      expect(from.getAttribute('aria-expanded')).toBe('true');
    });
    press(from, 'Enter');
    await waitFor(() => {
      expect(from.textContent).toContain('Ben Roy');
    });
    expect(document.activeElement).toBe(from);
    // Choosing the same person in "To" makes "To" switch to the other member.
    await waitFor(() => {
      expect(document.getElementById('payment-to')!.textContent).toContain('Asha Rao (you)');
    });

    const to = document.getElementById('payment-to')!;
    to.focus();
    press(to, 'ArrowDown');
    await waitFor(() => {
      expect(to.getAttribute('aria-expanded')).toBe('true');
    });
    press(to, 'Enter');
    await waitFor(() => {
      expect(to.textContent).toContain('Ben Roy');
    });

    typeFullValue(document.getElementById('payment-amount')!, '500.25');
  });
});

describe('Sheet and dropdown keyboard rules', () => {
  it('Escape closes only the open dropdown first, then the sheet', async () => {
    await renderExpensesReady();
    await openExpenseSheet();

    const split = document.getElementById('expense-split-method')!;
    fireEvent.click(split);
    await waitFor(() => {
      expect(screen.getByRole('listbox')).toBeTruthy();
    });
    expect(split.getAttribute('aria-expanded')).toBe('true');

    press(split, 'Escape');
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(split.getAttribute('aria-expanded')).toBe('false');
    expect(split.textContent).toContain('Equal split');
    expect(document.activeElement).toBe(split);
    expect(document.getElementById('expense-description')).not.toBeNull();

    press(split, 'Escape');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById('add-expense-button'));
    });
  });
});

describe('Dropdown', () => {
  const options: DropdownOption[] = [
    { value: 'paris', label: 'Paris', icon: <span>pin</span> },
    { value: 'berlin', label: 'Berlin' },
    { value: 'vienna', label: 'Vienna' },
    { value: 'barcelona', label: 'Barcelona' },
    { value: 'lisbon', label: 'Lisbon' },
  ];

  function Harness() {
    const [value, setValue] = useState('paris');
    return (
      <div>
        <button type="button">Outside</button>
        <label htmlFor="city">City</label>
        <Dropdown id="city" value={value} options={options} onChange={setValue} />
        <output data-testid="value">{value}</output>
      </div>
    );
  }

  it('shows the selected item on the trigger and other options below', async () => {
    render(<Harness />);
    const trigger = document.getElementById('city')!;
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent).toContain('Paris');

    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });
    const listbox = screen.getByRole('listbox');
    expect(listbox.textContent).not.toContain('Paris');
    const items = screen.getAllByRole('option').map((item) => item.textContent);
    expect(items).toEqual(['Berlin', 'Vienna', 'Barcelona', 'Lisbon']);
    expect(listbox.className).toContain('has-icons');
    expect(document.activeElement).toBe(trigger);
  });

  it('uses arrows, Enter and typeahead, then closes and keeps trigger focus', async () => {
    render(<Harness />);
    const trigger = document.getElementById('city')!;
    trigger.focus();

    press(trigger, 'ArrowDown');
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });
    expect(trigger.getAttribute('aria-activedescendant')).toBe('city-option-0');
    press(trigger, 'ArrowDown');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('city-option-1');
    press(trigger, 'ArrowUp');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('city-option-0');
    press(trigger, 'End');
    expect(trigger.getAttribute('aria-activedescendant')).toBe('city-option-3');
    press(trigger, 'Enter');

    await waitFor(() => {
      expect(screen.getByTestId('value').textContent).toBe('lisbon');
    });
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(trigger.textContent).toContain('Lisbon');
    expect(document.activeElement).toBe(trigger);

    // Typing a name opens the list on the match.
    press(trigger, 'b');
    press(trigger, 'a');
    press(trigger, 'r');
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
    });
    expect(trigger.getAttribute('aria-activedescendant')).toBe('city-option-3');
    press(trigger, 'Enter');
    await waitFor(() => {
      expect(screen.getByTestId('value').textContent).toBe('barcelona');
    });
  });

  it('closes on an outside press without changing the value', async () => {
    render(<Harness />);
    const trigger = document.getElementById('city')!;
    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => {
      expect(screen.getByRole('listbox')).toBeTruthy();
    });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(screen.getByTestId('value').textContent).toBe('paris');
  });

  it('selects an option with a click and stays a combobox', async () => {
    render(<Harness />);
    const trigger = document.getElementById('city')!;
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('option', { name: 'Vienna' }));
    await waitFor(() => {
      expect(screen.getByTestId('value').textContent).toBe('vienna');
    });
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(trigger.textContent).toContain('Vienna');
    expect(document.activeElement).toBe(trigger);
  });
});
