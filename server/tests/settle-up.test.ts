import { describe, expect, it } from 'vitest';
import {
  simplifyDebts,
  type BalanceEntry,
  type Transfer,
} from '../src/settlements/settle-up.js';

function applyTransfers(balances: BalanceEntry[], transfers: Transfer[]): Map<string, number> {
  const net = new Map(balances.map((balance) => [balance.userId, balance.netPaise]));
  for (const transfer of transfers) {
    net.set(transfer.fromUserId, (net.get(transfer.fromUserId) ?? 0) + transfer.amountPaise);
    net.set(transfer.toUserId, (net.get(transfer.toUserId) ?? 0) - transfer.amountPaise);
  }
  return net;
}

describe('Settle-up list', () => {
  it('returns no transfers when all balances are zero', () => {
    expect(simplifyDebts([])).toEqual([]);
    expect(
      simplifyDebts([
        { userId: 'asha', netPaise: 0 },
        { userId: 'ben', netPaise: 0 },
      ]),
    ).toEqual([]);
  });

  it('matches the largest debtor with the largest creditor', () => {
    expect(
      simplifyDebts([
        { userId: 'asha', netPaise: 8000 },
        { userId: 'ben', netPaise: -3000 },
        { userId: 'chitra', netPaise: -5000 },
      ]),
    ).toEqual([
      { fromUserId: 'chitra', toUserId: 'asha', amountPaise: 5000 },
      { fromUserId: 'ben', toUserId: 'asha', amountPaise: 3000 },
    ]);
  });

  it('settles several people in a few payments', () => {
    expect(
      simplifyDebts([
        { userId: 'asha', netPaise: 2000 },
        { userId: 'ben', netPaise: -1500 },
        { userId: 'chitra', netPaise: 1000 },
        { userId: 'dave', netPaise: -1500 },
      ]),
    ).toEqual([
      { fromUserId: 'ben', toUserId: 'asha', amountPaise: 1500 },
      { fromUserId: 'dave', toUserId: 'chitra', amountPaise: 1000 },
      { fromUserId: 'dave', toUserId: 'asha', amountPaise: 500 },
    ]);
  });

  it('breaks ties by join order', () => {
    expect(
      simplifyDebts([
        { userId: 'asha', netPaise: 1000 },
        { userId: 'ben', netPaise: -500 },
        { userId: 'chitra', netPaise: -500 },
        { userId: 'dave', netPaise: 1000 },
      ]),
    ).toEqual([
      // The credit tie (+1000) goes to Asha, so Ben pays Asha first.
      { fromUserId: 'ben', toUserId: 'asha', amountPaise: 500 },
      // Dave is now the largest creditor (+1000), so Chitra pays Dave.
      { fromUserId: 'chitra', toUserId: 'dave', amountPaise: 500 },
    ]);
  });

  it('clears every balance with at most one payment fewer than the number of people', () => {
    const cases: BalanceEntry[][] = [
      [
        { userId: 'asha', netPaise: 17000 },
        { userId: 'ben', netPaise: -7000 },
        { userId: 'chitra', netPaise: -10000 },
      ],
      [
        { userId: 'a', netPaise: 500 },
        { userId: 'b', netPaise: 300 },
        { userId: 'c', netPaise: -800 },
      ],
      [
        { userId: 'a', netPaise: -333 },
        { userId: 'b', netPaise: -333 },
        { userId: 'c', netPaise: 667 },
        { userId: 'd', netPaise: -1 },
      ],
      [
        { userId: 'a', netPaise: 123456 },
        { userId: 'b', netPaise: -123456 },
      ],
      [
        { userId: 'a', netPaise: 100 },
        { userId: 'b', netPaise: -40 },
        { userId: 'c', netPaise: -30 },
        { userId: 'd', netPaise: -30 },
        { userId: 'e', netPaise: 0 },
      ],
    ];

    for (const balances of cases) {
      const transfers = simplifyDebts(balances);
      const net = applyTransfers(balances, transfers);

      for (const value of net.values()) expect(value).toBe(0);
      expect(transfers.length).toBeLessThanOrEqual(balances.length - 1);
      expect(transfers.every((transfer) => transfer.amountPaise > 0)).toBe(true);
      expect(transfers.every((transfer) => transfer.fromUserId !== transfer.toUserId)).toBe(true);

      const owedTotal = balances
        .filter((balance) => balance.netPaise < 0)
        .reduce((sum, balance) => sum - balance.netPaise, 0);
      const transferTotal = transfers.reduce((sum, transfer) => sum + transfer.amountPaise, 0);
      expect(transferTotal).toBe(owedTotal);
    }
  });
});
