import { isUuid } from '../ids.js';
import {
  characterCount,
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';

export const EXPENSE_DESCRIPTION_MAX_LENGTH = 120;
/** 1,000,000,000 paise = ₹1,00,00,000 (one crore rupees). */
export const MAX_AMOUNT_PAISE = 1_000_000_000;

export interface ExpenseInput {
  description: string;
  amountPaise: number;
  /** Calendar date in YYYY-MM-DD form. */
  expenseDate: string;
  paidBy: string;
  splitMethod: 'equal';
  participantIds: string[];
}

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

/**
 * Checks the expense body against the group members. Money arrives as whole
 * paise, so the server never converts rupee text and never uses floats.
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

  let amountPaise = 0;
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

  if (source.splitMethod !== 'equal') {
    fields.splitMethod = 'Only equal split is available.';
  }

  let participantIds: string[] = [];
  const rawParticipants = source.participantIds;
  if (!Array.isArray(rawParticipants) || rawParticipants.length === 0) {
    fields.participantIds = 'Choose at least one person to split with.';
  } else if (rawParticipants.some((id) => typeof id !== 'string' || !isUuid(id))) {
    fields.participantIds = 'Choose people from this group.';
  } else {
    const ids = rawParticipants as string[];
    if (ids.some((id) => !members.has(id))) {
      fields.participantIds = 'Choose people from this group.';
    } else if (new Set(ids).size !== ids.length) {
      fields.participantIds = 'Do not choose the same person twice.';
    } else {
      participantIds = ids;
    }
  }

  if (!fields.amountPaise && !fields.participantIds && amountPaise < participantIds.length) {
    fields.amountPaise = 'The amount is too small to split between these people.';
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields };

  return {
    ok: true,
    value: {
      description,
      amountPaise,
      expenseDate,
      paidBy,
      splitMethod: 'equal',
      participantIds,
    },
  };
}
