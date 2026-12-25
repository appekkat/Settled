import { isUuid } from '../ids.js';
import {
  characterCount,
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';
import type { ExactShareInput, PercentShareInput } from './split.js';

export const EXPENSE_DESCRIPTION_MAX_LENGTH = 120;
/** 1,000,000,000 paise = ₹1,00,00,000 (one crore rupees). */
export const MAX_AMOUNT_PAISE = 1_000_000_000;

export interface ExpenseBaseInput {
  description: string;
  amountPaise: number;
  /** Calendar date in YYYY-MM-DD form. */
  expenseDate: string;
  paidBy: string;
}

export interface EqualExpenseInput extends ExpenseBaseInput {
  splitMethod: 'equal';
  participantIds: string[];
}

export interface ExactExpenseInput extends ExpenseBaseInput {
  splitMethod: 'exact';
  shares: ExactShareInput[];
}

export interface PercentExpenseInput extends ExpenseBaseInput {
  splitMethod: 'percentage';
  percents: PercentShareInput[];
}

export type ExpenseInput = EqualExpenseInput | ExactExpenseInput | PercentExpenseInput;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date in YYYY-MM-DD form, from 1900 to 2100. */
export function isValidExpenseDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;

  const year = Number(match[1] ?? '');
  const month = Number(match[2] ?? '');
  const day = Number(match[3] ?? '');
  if (year < 1900 || year > 2100) return false;

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function parseEqualParticipants(
  raw: unknown,
  members: Set<string>,
): { ok: true; ids: string[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Choose at least one person to split with.' };
  }
  if (raw.some((id) => typeof id !== 'string' || !isUuid(id))) {
    return { ok: false, message: 'Choose people from this group.' };
  }
  const ids = raw as string[];
  if (ids.some((id) => !members.has(id))) {
    return { ok: false, message: 'Choose people from this group.' };
  }
  if (new Set(ids).size !== ids.length) {
    return { ok: false, message: 'Do not choose the same person twice.' };
  }
  return { ok: true, ids };
}

function readUserIds(
  raw: unknown,
  members: Set<string>,
): { ok: true; entries: { userId: string; item: Record<string, unknown> }[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Choose at least one person to split with.' };
  }
  const seen = new Set<string>();
  const entries: { userId: string; item: Record<string, unknown> }[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.userId !== 'string' ||
      !isUuid(item.userId) ||
      !members.has(item.userId)
    ) {
      return { ok: false, message: 'Choose people from this group.' };
    }
    if (seen.has(item.userId)) {
      return { ok: false, message: 'Do not choose the same person twice.' };
    }
    seen.add(item.userId);
    entries.push({ userId: item.userId, item });
  }
  return { ok: true, entries };
}

function parseExactShares(
  raw: unknown,
  members: Set<string>,
  totalPaise: number | null,
): { ok: true; shares: ExactShareInput[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Choose at least one person and enter their share.' };
  }
  const users = readUserIds(raw, members);
  if (!users.ok) return users;

  const shares: ExactShareInput[] = [];
  for (const { userId, item } of users.entries) {
    const sharePaise = item.sharePaise;
    if (typeof sharePaise !== 'number' || !Number.isInteger(sharePaise)) {
      return { ok: false, message: 'Enter each share in whole paise.' };
    }
    if (sharePaise <= 0) {
      return { ok: false, message: 'Each share must be more than zero.' };
    }
    if (sharePaise > MAX_AMOUNT_PAISE) {
      return { ok: false, message: 'Each share must be ₹1,00,00,000 or less.' };
    }
    shares.push({ userId, sharePaise });
  }

  if (totalPaise !== null) {
    const sum = shares.reduce((total, share) => total + share.sharePaise, 0);
    if (sum !== totalPaise) {
      return { ok: false, message: 'The shares must add up to the total amount.' };
    }
  }
  return { ok: true, shares };
}

function parsePercentShares(
  raw: unknown,
  members: Set<string>,
): { ok: true; percents: PercentShareInput[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, message: 'Choose at least one person and enter their percentage.' };
  }
  const users = readUserIds(raw, members);
  if (!users.ok) return users;

  const percents: PercentShareInput[] = [];
  for (const { userId, item } of users.entries) {
    const percentBp = item.percentBp;
    if (typeof percentBp !== 'number' || !Number.isInteger(percentBp)) {
      return { ok: false, message: 'Enter each percentage with up to 2 decimals.' };
    }
    if (percentBp < 1 || percentBp > 10000) {
      return { ok: false, message: 'Each percentage must be more than 0% and up to 100%.' };
    }
    percents.push({ userId, percentBp });
  }

  const sum = percents.reduce((total, share) => total + share.percentBp, 0);
  if (sum !== 10000) {
    return { ok: false, message: 'The percentages must add up to 100%.' };
  }
  return { ok: true, percents };
}

/**
 * Checks the expense body against the group members. Money arrives as whole
 * paise and percentages as whole basis points (10000 = 100%), so the server
 * never converts rupee or percent text and never uses floats for money.
 */
export function validateExpenseInput(
  body: unknown,
  memberIds: string[],
): ValidationResult<ExpenseInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};
  const members = new Set(memberIds);

  let description = '';
  if (typeof source.description !== 'string') {
    fields.description = 'Enter a description.';
  } else {
    description = source.description.trim();
    if (characterCount(description) < 1) {
      fields.description = 'Enter a description.';
    } else if (characterCount(description) > EXPENSE_DESCRIPTION_MAX_LENGTH) {
      fields.description = `Use ${EXPENSE_DESCRIPTION_MAX_LENGTH} characters or fewer for the description.`;
    }
  }

  let amountPaise: number | null = null;
  const rawAmount = source.amountPaise;
  if (typeof rawAmount !== 'number' || !Number.isInteger(rawAmount)) {
    fields.amountPaise = 'Enter an amount in whole paise.';
  } else if (rawAmount <= 0) {
    fields.amountPaise = 'Enter an amount greater than zero.';
  } else if (rawAmount > MAX_AMOUNT_PAISE) {
    fields.amountPaise = 'The amount must be ₹1,00,00,000 or less.';
  } else {
    amountPaise = rawAmount;
  }

  let expenseDate = '';
  if (typeof source.expenseDate !== 'string' || !isValidExpenseDate(source.expenseDate)) {
    fields.expenseDate = 'Enter a valid date.';
  } else {
    expenseDate = source.expenseDate;
  }

  let paidBy = '';
  const rawPaidBy = source.paidBy;
  if (typeof rawPaidBy !== 'string' || !isUuid(rawPaidBy)) {
    fields.paidBy = 'Choose who paid.';
  } else if (!members.has(rawPaidBy)) {
    fields.paidBy = 'The payer must be a member of this group.';
  } else {
    paidBy = rawPaidBy;
  }

  const rawMethod = source.splitMethod;
  const splitMethod =
    rawMethod === 'equal' || rawMethod === 'exact' || rawMethod === 'percentage'
      ? rawMethod
      : null;
  if (splitMethod === null) {
    fields.splitMethod = 'Choose a valid split method.';
  }

  let equalParticipants: string[] = [];
  let exactShares: ExactShareInput[] = [];
  let percentShares: PercentShareInput[] = [];

  if (splitMethod === 'equal') {
    const participants = parseEqualParticipants(source.participantIds, members);
    if (!participants.ok) {
      fields.participantIds = participants.message;
    } else {
      equalParticipants = participants.ids;
      if (amountPaise !== null && amountPaise < equalParticipants.length) {
        fields.amountPaise = 'The amount is too small to split between these people.';
      }
    }
  } else if (splitMethod === 'exact') {
    const shares = parseExactShares(source.splits, members, amountPaise);
    if (!shares.ok) fields.splits = shares.message;
    else exactShares = shares.shares;
  } else if (splitMethod === 'percentage') {
    const percents = parsePercentShares(source.splits, members);
    if (!percents.ok) fields.splits = percents.message;
    else percentShares = percents.percents;
  }

  if (Object.keys(fields).length > 0 || amountPaise === null || splitMethod === null) {
    return { ok: false, fields };
  }

  const base: ExpenseBaseInput = { description, amountPaise, expenseDate, paidBy };
  if (splitMethod === 'equal') {
    return { ok: true, value: { ...base, splitMethod, participantIds: equalParticipants } };
  }
  if (splitMethod === 'exact') {
    return { ok: true, value: { ...base, splitMethod, shares: exactShares } };
  }
  return { ok: true, value: { ...base, splitMethod, percents: percentShares } };
}
