import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import jsQR from 'jsqr';
import { ExpensesPanel } from '../components/ExpensesPanel';
import { QrCode, buildUpiUri } from '../components/QrCode';
import { ApiError, type GroupDetails, type Transfer, type User } from '../api';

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
const ben: User = { id: 'u-ben', email: 'ben@example.com', name: 'Ben Roy' };

const group: GroupDetails = {
  id: 'g-1',
  name: 'Goa Trip',
  createdAt: '2026-01-01T00:00:00.000Z',
  members: [
    { id: asha.id, name: asha.name, email: asha.email, joinedAt: '2026-01-01T00:00:00.000Z' },
    { id: ben.id, name: ben.name, email: ben.email, joinedAt: '2026-01-02T00:00:00.000Z' },
  ],
};

let upiStore: string | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  upiStore = null;
  api.fetchExpenses.mockResolvedValue([]);
  api.fetchBalances.mockResolvedValue([
    { userId: asha.id, netPaise: 0 },
    { userId: ben.id, netPaise: 0 },
  ]);
  api.fetchSettleUp.mockResolvedValue([]);
  api.fetchPayments.mockResolvedValue([]);
  api.fetchMyUpi.mockImplementation(async () => upiStore);
  api.updateMyUpi.mockImplementation(async (next: string | null) => {
    upiStore = next === null ? null : next.trim().toLowerCase();
    return upiStore;
  });
});

afterEach(() => {
  cleanup();
});

function renderPanel(user: User = asha) {
  return render(
    <ExpensesPanel user={user} group={group} onSessionExpired={vi.fn()} inviteSection={null} />,
  );
}

async function openTab(name: string) {
  await waitFor(() => {
    expect(document.getElementById('add-expense-button')).not.toBeNull();
  });
  const tab = screen.getByRole('tab', { name });
  tab.focus();
  fireEvent.click(tab);
}

function typeInto(element: HTMLElement, text: string) {
  const input = element as HTMLInputElement;
  input.focus();
  let value = input.value;
  for (const char of text) {
    value += char;
    fireEvent.change(input, { target: { value } });
    expect(input.value).toBe(value);
    expect(document.activeElement).toBe(input);
  }
}

describe('Members can add, edit and remove their own UPI ID', () => {
  it('adds, edits and removes a UPI ID on the Members tab', async () => {
    renderPanel();
    await openTab('Members');

    expect(screen.getByText(/No UPI ID added yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add UPI ID' }));

    const input = document.getElementById('upi-id') as HTMLInputElement;
    typeInto(input, 'asha@okaxis');
    fireEvent.click(screen.getByRole('button', { name: 'Save UPI ID' }));

    await waitFor(() => {
      expect(api.updateMyUpi).toHaveBeenCalledWith('asha@okaxis');
    });
    await waitFor(() => {
      expect(screen.getByText('asha@okaxis')).toBeTruthy();
    });
    expect(screen.getByRole('status').textContent).toContain('UPI ID saved.');

    fireEvent.click(screen.getByRole('button', { name: 'Edit UPI ID' }));
    const editInput = document.getElementById('upi-id') as HTMLInputElement;
    expect(editInput.value).toBe('asha@okaxis');
    editInput.focus();
    fireEvent.change(editInput, { target: { value: 'asha@ybl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save UPI ID' }));
    await waitFor(() => {
      expect(api.updateMyUpi).toHaveBeenCalledWith('asha@ybl');
    });
    await waitFor(() => {
      expect(screen.getByText('asha@ybl')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Remove UPI ID' }));
    await waitFor(() => {
      expect(api.updateMyUpi).toHaveBeenCalledWith(null);
    });
    await waitFor(() => {
      expect(screen.getByText(/No UPI ID added yet/)).toBeTruthy();
    });
    expect(screen.getByRole('status').textContent).toContain('UPI ID removed.');
  });

  it('shows the server error and keeps the typed value when a UPI ID is not valid', async () => {
    api.updateMyUpi.mockRejectedValueOnce(
      new ApiError(400, 'validation_error', 'Check the form and try again.', {
        upiId: 'Enter a valid UPI ID like name@bank.',
      }),
    );
    renderPanel();
    await openTab('Members');
    fireEvent.click(screen.getByRole('button', { name: 'Add UPI ID' }));

    const input = document.getElementById('upi-id') as HTMLInputElement;
    typeInto(input, 'not a upi id');
    fireEvent.click(screen.getByRole('button', { name: 'Save UPI ID' }));

    await waitFor(() => {
      expect(screen.getByText('Enter a valid UPI ID like name@bank.')).toBeTruthy();
    });
    expect(input.value).toBe('not a upi id');
    expect(document.activeElement).toBe(input);
  });
});

describe('Pay sheet with UPI QR', () => {
  const transfer: Transfer = {
    fromUserId: asha.id,
    toUserId: ben.id,
    amountPaise: 12345,
    toUpiId: 'ben@ybl',
  };

  it('shows the receiver, amount, UPI ID, QR code and copy buttons, with no app-opening link', async () => {
    api.fetchSettleUp.mockResolvedValue([transfer]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderPanel();
    await openTab('Settle up');

    const payButton = await screen.findByRole('button', { name: 'Pay Ben Roy ₹123.45' });
    fireEvent.click(payButton);

    const dialog = await screen.findByRole('dialog', { name: 'Pay Ben Roy' });
    expect(within(dialog).getByText('₹123.45')).toBeTruthy();
    expect(within(dialog).getByText('ben@ybl')).toBeTruthy();
    expect(
      within(dialog).getByRole('img', { name: 'QR code to pay Ben Roy ₹123.45' }),
    ).toBeTruthy();

    // No upi:// link or button, no "I've paid", no pending state, no verified claim.
    expect(document.querySelector('a[href^="upi://"], [action^="upi://"]')).toBeNull();
    expect(dialog.querySelector('a')).toBeNull();
    expect(dialog.textContent).not.toMatch(/I've paid|pending|verified/i);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy UPI ID' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('ben@ybl');
    });
    expect(within(dialog).getByRole('status').textContent).toContain('UPI ID copied.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy amount' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('123.45');
    });
    expect(within(dialog).getByRole('status').textContent).toContain('Amount copied.');
  });

  it('says when the receiver has no UPI ID and shows no QR code', async () => {
    api.fetchSettleUp.mockResolvedValue([{ ...transfer, toUpiId: null }]);
    renderPanel();
    await openTab('Settle up');

    fireEvent.click(await screen.findByRole('button', { name: 'Pay Ben Roy ₹123.45' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pay Ben Roy' });

    expect(dialog.textContent).toContain('Ben Roy has not added a UPI ID yet.');
    expect(within(dialog).queryByRole('img', { name: /QR code/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Copy UPI ID' })).toBeNull();
    expect(dialog.innerHTML).not.toContain('upi://');
    expect(dialog.textContent).not.toMatch(/verified/i);
  });

  it('draws a QR code that decodes to the correct UPI payment text', () => {
    const uri = buildUpiUri({ upiId: 'ben@ybl', name: 'Ben Roy', amountPaise: 12345 });
    expect(uri).toBe('upi://pay?pa=ben%40ybl&pn=Ben%20Roy&am=123.45&cu=INR');

    render(<QrCode value={uri} label="Test QR" />);
    const svg = screen.getByRole('img', { name: 'Test QR' });
    const viewBox = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const size = viewBox[2]!;
    const path = svg.querySelector('path')!.getAttribute('d')!;
    const dark = new Set<string>();
    for (const match of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      dark.add(`${match[1]},${match[2]}`);
    }
    expect(dark.size).toBeGreaterThan(10);

    const scale = 6;
    const width = size * scale;
    const pixels = new Uint8ClampedArray(width * width * 4);
    for (let y = 0; y < width; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const moduleX = Math.floor(x / scale);
        const moduleY = Math.floor(y / scale);
        const value = dark.has(`${moduleX},${moduleY}`) ? 0 : 255;
        const index = (y * width + x) * 4;
        pixels[index] = value;
        pixels[index + 1] = value;
        pixels[index + 2] = value;
        pixels[index + 3] = 255;
      }
    }
    const decoded = jsQR(pixels, width, width);
    expect(decoded?.data).toBe(uri);
  });
});

describe('Only the receiver sees "Got it" and it records one payment', () => {
  const owedToAsha: Transfer = {
    fromUserId: ben.id,
    toUserId: asha.id,
    amountPaise: 3000,
    toUpiId: null,
  };

  it('shows Got it to the receiver, asks for confirmation and records the payment', async () => {
    api.fetchSettleUp.mockResolvedValue([owedToAsha]);
    const payment = {
      id: 'p-1',
      groupId: group.id,
      fromUserId: ben.id,
      toUserId: asha.id,
      amountPaise: 3000,
      recordedBy: asha.id,
      createdAt: '2026-12-28T00:00:00.000Z',
    };
    api.confirmSettlement.mockImplementation(async () => {
      api.fetchSettleUp.mockResolvedValue([]);
      return payment;
    });

    renderPanel(asha);
    await openTab('Settle up');

    const gotIt = await screen.findByRole('button', {
      name: 'Got it from Ben Roy for ₹30.00',
    });
    // The receiver does not see a Pay button for a line owed to them.
    expect(screen.queryByRole('button', { name: 'Pay Asha Rao ₹30.00' })).toBeNull();
    expect(screen.getByRole('button', { name: /Use payment from Ben Roy/ })).toBeTruthy();

    fireEvent.click(gotIt);
    let dialog = await screen.findByRole('dialog', { name: 'Confirm you got the money' });
    expect(dialog.textContent).toMatch(/Ben Roy owes you ₹30\.00/);
    expect(dialog.textContent).not.toMatch(/verified/i);
    expect(api.confirmSettlement).not.toHaveBeenCalled();

    // Cancel closes the sheet without recording anything.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Confirm you got the money' })).toBeNull();
    });
    expect(api.confirmSettlement).not.toHaveBeenCalled();

    // Confirm records the payment through the server.
    fireEvent.click(gotIt);
    dialog = await screen.findByRole('dialog', { name: 'Confirm you got the money' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, I got it' }));

    await waitFor(() => {
      expect(api.confirmSettlement).toHaveBeenCalledTimes(1);
    });
    expect(api.confirmSettlement).toHaveBeenCalledWith(group.id, {
      fromUserId: ben.id,
      amountPaise: 3000,
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Confirm you got the money' })).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('All settled up.')).toBeTruthy();
    });
  });

  it('shows Pay and no Got it to the payer', async () => {
    api.fetchSettleUp.mockResolvedValue([owedToAsha]);
    renderPanel(ben);
    await openTab('Settle up');

    expect(
      await screen.findByRole('button', { name: 'Pay Asha Rao ₹30.00' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Got it from Ben Roy for ₹30.00' }),
    ).toBeNull();
  });

  it('shows the server message and refreshes when the line changed before confirmation', async () => {
    api.fetchSettleUp.mockResolvedValue([owedToAsha]);
    api.confirmSettlement.mockRejectedValueOnce(
      new ApiError(
        409,
        'settlement_not_pending',
        'This payment was already recorded, or the amounts changed. The list has been refreshed.',
      ),
    );

    renderPanel(asha);
    await openTab('Settle up');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Got it from Ben Roy for ₹30.00' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Confirm you got the money' });
    // The line is already gone on the next refresh; the sheet explains it.
    api.fetchSettleUp.mockResolvedValue([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, I got it' }));

    await waitFor(() => {
      expect(
        screen.getByText(/This payment was already recorded, or the amounts changed/),
      ).toBeTruthy();
    });
    expect(screen.getByText(/not pending any more/)).toBeTruthy();
  });
});

