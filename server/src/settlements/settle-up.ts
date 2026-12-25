export interface BalanceEntry {
  userId: string;
  /** Positive means the member gets money back. Negative means the member owes money. */
  netPaise: number;
}

export interface Transfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

/**
 * Simplifies debts with a greedy match. Each round pairs the largest debtor
 * (most negative balance) with the largest creditor (most positive balance)
 * and moves the smaller of the two amounts. It repeats until every balance is
 * zero. Ties go to the earlier entry, which is member join order.
 */
export function simplifyDebts(balances: BalanceEntry[]): Transfer[] {
  const rows = balances.map((balance, index) => ({
    userId: balance.userId,
    netPaise: balance.netPaise,
    index,
  }));
  const transfers: Transfer[] = [];

  while (true) {
    let debtor: (typeof rows)[number] | null = null;
    let creditor: (typeof rows)[number] | null = null;

    for (const row of rows) {
      if (row.netPaise < 0) {
        if (
          !debtor ||
          row.netPaise < debtor.netPaise ||
          (row.netPaise === debtor.netPaise && row.index < debtor.index)
        ) {
          debtor = row;
        }
      } else if (row.netPaise > 0) {
        if (
          !creditor ||
          row.netPaise > creditor.netPaise ||
          (row.netPaise === creditor.netPaise && row.index < creditor.index)
        ) {
          creditor = row;
        }
      }
    }

    if (!debtor || !creditor) break;

    const amountPaise = Math.min(-debtor.netPaise, creditor.netPaise);
    transfers.push({ fromUserId: debtor.userId, toUserId: creditor.userId, amountPaise });
    debtor.netPaise += amountPaise;
    creditor.netPaise -= amountPaise;
  }

  return transfers;
}
