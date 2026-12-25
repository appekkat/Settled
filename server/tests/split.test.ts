import { describe, expect, it } from 'vitest';
import { splitEqually } from '../src/expenses/split.js';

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
