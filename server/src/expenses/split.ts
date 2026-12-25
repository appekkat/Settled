export interface SplitShare {
  userId: string;
  sharePaise: number;
  percentBp: number | null;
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
