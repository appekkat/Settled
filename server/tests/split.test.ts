import { describe, expect, it } from 'vitest';
import { splitByPercent, splitEqually, splitExact } from '../src/expenses/split.js';

describe('Equal split', () => {
  it('puts leftover paise on the first people in join order', () => {
    expect(splitEqually(10000, ['asha', 'ben', 'chitra'])).toEqual([
      { userId: 'asha', sharePaise: 3334, percentBp: null },
      { userId: 'ben', sharePaise: 3333, percentBp: null },
      { userId: 'chitra', sharePaise: 3333, percentBp: null },
    ]);

    expect(splitEqually(5, ['asha', 'ben', 'chitra']).map((split) => split.sharePaise)).toEqual([
      2, 2, 1,
    ]);
    expect(splitEqually(100, ['asha'])).toEqual([
      { userId: 'asha', sharePaise: 100, percentBp: null },
    ]);
  });

  it('always adds up to the total with shares that differ by at most 1 paise', () => {
    const totals = [
      1, 2, 3, 4, 5, 7, 9, 10, 11, 99, 100, 101, 999, 1000, 1001, 123456, 1_000_000,
      999_999_999, 1_000_000_000,
    ];

    for (const total of totals) {
      for (let count = 1; count <= 9; count += 1) {
        if (total < count) continue;
        const ids = Array.from({ length: count }, (_, index) => `person-${index}`);
        const splits = splitEqually(total, ids);
        const shares = splits.map((split) => split.sharePaise);
        const sum = shares.reduce((acc, share) => acc + share, 0);

        expect(splits.map((split) => split.userId)).toEqual(ids);
        expect(sum).toBe(total);
        expect(shares.every((share) => Number.isInteger(share) && share >= 1)).toBe(true);
        expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1);
        expect(splits.every((split) => split.percentBp === null)).toBe(true);
      }
    }
  });

  it('rejects an amount that is too small or not whole', () => {
    expect(() => splitEqually(2, ['asha', 'ben', 'chitra'])).toThrow();
    expect(() => splitEqually(10.5, ['asha'])).toThrow();
    expect(() => splitEqually(0, ['asha'])).toThrow();
    expect(() => splitEqually(10, [])).toThrow();
  });
});

describe('Exact split', () => {
  it('keeps each share as given, in join order', () => {
    expect(
      splitExact([
        { userId: 'asha', sharePaise: 2000 },
        { userId: 'ben', sharePaise: 3000 },
        { userId: 'chitra', sharePaise: 5000 },
      ]),
    ).toEqual([
      { userId: 'asha', sharePaise: 2000, percentBp: null },
      { userId: 'ben', sharePaise: 3000, percentBp: null },
      { userId: 'chitra', sharePaise: 5000, percentBp: null },
    ]);
  });

  it('rejects empty, zero, negative, or fractional shares', () => {
    expect(() => splitExact([])).toThrow();
    expect(() => splitExact([{ userId: 'asha', sharePaise: 0 }])).toThrow();
    expect(() => splitExact([{ userId: 'asha', sharePaise: -10 }])).toThrow();
    expect(() => splitExact([{ userId: 'asha', sharePaise: 10.5 }])).toThrow();
  });
});

describe('Percentage split', () => {
  it('gives leftover paise to the largest fractional remainders', () => {
    // ₹10 split 33.33% / 33.33% / 33.34%. Each floor is 333 paise, so 1 paise
    // goes to the largest remainder (33.34%, the third person).
    expect(
      splitByPercent(1000, [
        { userId: 'asha', percentBp: 3333 },
        { userId: 'ben', percentBp: 3333 },
        { userId: 'chitra', percentBp: 3334 },
      ]),
    ).toEqual([
      { userId: 'asha', sharePaise: 333, percentBp: 3333 },
      { userId: 'ben', sharePaise: 333, percentBp: 3333 },
      { userId: 'chitra', sharePaise: 334, percentBp: 3334 },
    ]);
  });

  it('breaks remainder ties by join order', () => {
    // 1 paise split 50/50: both remainders are equal, so the first person gets it.
    expect(
      splitByPercent(1, [
        { userId: 'asha', percentBp: 5000 },
        { userId: 'ben', percentBp: 5000 },
      ]),
    ).toEqual([
      { userId: 'asha', sharePaise: 1, percentBp: 5000 },
      { userId: 'ben', sharePaise: 0, percentBp: 5000 },
    ]);
  });

  it('always adds up to the total for many amounts and percentages', () => {
    const totals = [1, 2, 3, 7, 10, 99, 100, 101, 999, 1000, 1001, 123456, 1_000_000, 1_000_000_000];
    const patterns = [
      [10000],
      [5000, 5000],
      [3333, 3333, 3334],
      [7000, 3000],
      [1250, 1250, 1250, 1250, 5000],
      [1111, 2222, 3333, 3334],
      [1, 9999],
      [9999, 1],
      [100, 100, 100, 100, 100, 100, 100, 100, 100, 9100],
    ];

    for (const total of totals) {
      for (const pattern of patterns) {
        const entries = pattern.map((percentBp, index) => ({
          userId: `person-${index}`,
          percentBp,
        }));
        const splits = splitByPercent(total, entries);
        const sum = splits.reduce((acc, split) => acc + split.sharePaise, 0);

        expect(sum).toBe(total);
        expect(splits.map((split) => split.percentBp)).toEqual(pattern);
        expect(splits.every((split) => Number.isInteger(split.sharePaise))).toBe(true);
        expect(splits.every((split) => split.sharePaise >= 0)).toBe(true);
      }
    }
  });

  it('rejects percentages that are not whole basis points or do not add up to 100%', () => {
    expect(() => splitByPercent(1000, [])).toThrow();
    expect(() => splitByPercent(1000, [{ userId: 'asha', percentBp: 5000 }])).toThrow();
    expect(
      () =>
        splitByPercent(1000, [
          { userId: 'asha', percentBp: 5000 },
          { userId: 'ben', percentBp: 5001 },
        ]),
    ).toThrow();
    expect(() => splitByPercent(1000, [{ userId: 'asha', percentBp: 0 }])).toThrow();
    expect(() => splitByPercent(1000, [{ userId: 'asha', percentBp: 10001 }])).toThrow();
    expect(() => splitByPercent(1000, [{ userId: 'asha', percentBp: 3333.5 }])).toThrow();
    expect(() => splitByPercent(0, [{ userId: 'asha', percentBp: 10000 }])).toThrow();
  });
});
