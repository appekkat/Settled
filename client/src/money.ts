export const MAX_AMOUNT_PAISE = 1_000_000_000;

/**
 * Reads rupee text like "1250" or "1250.50" into whole paise with integer
 * maths only. Returns null when the text is not a valid amount.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const value = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;

  const rupeesText = (match[1] ?? '').replace(/^0+(?=\d)/, '');
  if (rupeesText.length > 8) return null;

  const rupees = Number(rupeesText);
  const paiseText = (match[2] ?? '').padEnd(2, '0');
  const paise = rupees * 100 + Number(paiseText);
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > MAX_AMOUNT_PAISE) return null;
  return paise;
}

function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;

  const lastThree = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups: string[] = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0) groups.unshift(rest);
  return `${groups.join(',')},${lastThree}`;
}

/** Formats whole paise as rupees, like ₹1,250.50. */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remainder = abs - rupees * 100;
  return `${sign}₹${groupIndian(String(rupees))}.${String(remainder).padStart(2, '0')}`;
}

/** Formats whole paise for an amount box, like 1250.50 (no symbol or commas). */
export function paiseToRupeeInput(paise: number): string {
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remainder = abs - rupees * 100;
  return `${rupees}.${String(remainder).padStart(2, '0')}`;
}

/**
 * Reads percent text like "33.33" into whole basis points (10000 = 100%) with
 * integer maths only. Returns null when the text is not a valid percentage.
 */
export function parsePercentToBasisPoints(raw: string): number | null {
  const value = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;

  const wholeText = (match[1] ?? '').replace(/^0+(?=\d)/, '');
  if (wholeText.length > 3) return null;

  const whole = Number(wholeText);
  const fractionText = (match[2] ?? '').padEnd(2, '0');
  const basisPoints = whole * 100 + Number(fractionText);
  if (!Number.isSafeInteger(basisPoints) || basisPoints <= 0 || basisPoints > 10000) return null;
  return basisPoints;
}

/** Formats basis points for a percent box, like 33.33 (no % sign). */
export function basisPointsToPercentInput(basisPoints: number): string {
  const abs = Math.abs(basisPoints);
  const whole = Math.floor(abs / 100);
  const fraction = abs - whole * 100;
  const sign = basisPoints < 0 ? '-' : '';
  return `${sign}${whole}.${String(fraction).padStart(2, '0')}`;
}

/** Formats basis points as a percentage, like 33.33%. */
export function formatBasisPoints(basisPoints: number): string {
  return `${basisPointsToPercentInput(basisPoints)}%`;
}
