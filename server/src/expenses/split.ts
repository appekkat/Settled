export interface SplitShare {
  userId: string;
  sharePaise: number;
  percentBp: number | null;
}

export interface ExactShareInput {
  userId: string;
  sharePaise: number;
}

export interface PercentShareInput {
  userId: string;
  /** Basis points: 10000 = 100%, 3333 = 33.33%. */
  percentBp: number;
}

/**
 * Splits an amount equally in whole paise. Leftover paise go one each to the
 * first people in the list, which is member join order. The shares always add
 * up to the total. The amount must cover at least 1 paise per person.
 */
export function splitEqually(totalPaise: number, participantIds: string[]): SplitShare[] {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0) {
    throw new Error('Equal split needs a positive whole amount in paise.');
  }
  if (participantIds.length === 0) {
    throw new Error('Equal split needs at least one participant.');
  }
  if (totalPaise < participantIds.length) {
    throw new Error('Equal split needs at least 1 paise for each participant.');
  }

  const base = Math.floor(totalPaise / participantIds.length);
  const remainder = totalPaise - base * participantIds.length;

  return participantIds.map((userId, index) => ({
    userId,
    sharePaise: base + (index < remainder ? 1 : 0),
    percentBp: null,
  }));
}

/** Keeps exact shares as they are. Each share must be positive whole paise. */
export function splitExact(entries: ExactShareInput[]): SplitShare[] {
  if (entries.length === 0) {
    throw new Error('Exact split needs at least one participant.');
  }
  for (const entry of entries) {
    if (!Number.isInteger(entry.sharePaise) || entry.sharePaise <= 0) {
      throw new Error('Each exact share must be a positive whole amount in paise.');
    }
  }
  return entries.map((entry) => ({
    userId: entry.userId,
    sharePaise: entry.sharePaise,
    percentBp: null,
  }));
}

/**
 * Splits an amount by percentage in whole paise, using integer maths only.
 * Each share starts at floor(total * percentBp / 10000). Leftover paise go one
 * each to the largest fractional remainders. Ties go to the earlier entry,
 * which is member join order. Percentages must add up to 10000 basis points.
 * A share can come out as 0 paise for very small amounts; callers must check.
 */
export function splitByPercent(totalPaise: number, entries: PercentShareInput[]): SplitShare[] {
  if (!Number.isInteger(totalPaise) || totalPaise <= 0) {
    throw new Error('Percentage split needs a positive whole amount in paise.');
  }
  if (entries.length === 0) {
    throw new Error('Percentage split needs at least one participant.');
  }

  let percentTotal = 0;
  for (const entry of entries) {
    if (!Number.isInteger(entry.percentBp) || entry.percentBp < 1 || entry.percentBp > 10000) {
      throw new Error('Each percentage must be between 0.01% and 100%.');
    }
    percentTotal += entry.percentBp;
  }
  if (percentTotal !== 10000) {
    throw new Error('Percentages must add up to 100.');
  }

  const rows = entries.map((entry, index) => {
    // 1,000,000,000 * 10,000 = 10,000,000,000,000, a safe integer.
    const product = totalPaise * entry.percentBp;
    return {
      userId: entry.userId,
      percentBp: entry.percentBp,
      sharePaise: Math.floor(product / 10000),
      remainder: product % 10000,
      index,
    };
  });

  const assigned = rows.reduce((sum, row) => sum + row.sharePaise, 0);
  let leftover = totalPaise - assigned;
  const order = [...rows].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const row of order) {
    if (leftover <= 0) break;
    row.sharePaise += 1;
    leftover -= 1;
  }

  return rows.map((row) => ({
    userId: row.userId,
    sharePaise: row.sharePaise,
    percentBp: row.percentBp,
  }));
}
