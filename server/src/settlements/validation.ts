import { isUuid } from '../ids.js';
import {
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';

/** 1,000,000,000 paise = ₹1,00,00,000 (one crore rupees). */
const MAX_AMOUNT_PAISE = 1_000_000_000;

export interface PaymentInput {
  fromUserId: string;
  toUserId: string;
  amountPaise: number;
}

/**
 * Checks a recorded payment body against the group members. Money arrives as
 * whole paise. Any two different members may record a payment of any amount.
 */
export function validatePaymentInput(
  body: unknown,
  memberIds: string[],
): ValidationResult<PaymentInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};
  const members = new Set(memberIds);

  let fromUserId = '';
  const rawFrom = source.fromUserId;
  if (typeof rawFrom !== 'string' || !isUuid(rawFrom)) {
    fields.fromUserId = 'Choose who paid.';
  } else if (!members.has(rawFrom)) {
    fields.fromUserId = 'The payer must be a member of this group.';
  } else {
    fromUserId = rawFrom;
  }

  let toUserId = '';
  const rawTo = source.toUserId;
  if (typeof rawTo !== 'string' || !isUuid(rawTo)) {
    fields.toUserId = 'Choose who received the money.';
  } else if (!members.has(rawTo)) {
    fields.toUserId = 'The receiver must be a member of this group.';
  } else if (rawTo === fromUserId) {
    fields.toUserId = 'Choose two different people.';
  } else {
    toUserId = rawTo;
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

  if (Object.keys(fields).length > 0) return { ok: false, fields };

  return { ok: true, value: { fromUserId, toUserId, amountPaise } };
}

export interface SettlementConfirmInput {
  fromUserId: string;
  amountPaise: number;
}

/**
 * Checks the body of a receiver's "Got it" confirmation. The receiver is always
 * the signed-in user, so the body has no receiver field. Any `toUserId` in the
 * body is ignored.
 */
export function validateSettlementConfirm(
  body: unknown,
  memberIds: string[],
  receiverId: string,
): ValidationResult<SettlementConfirmInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};
  const members = new Set(memberIds);

  let fromUserId = '';
  const rawFrom = source.fromUserId;
  if (typeof rawFrom !== 'string' || !isUuid(rawFrom)) {
    fields.fromUserId = 'Choose who paid.';
  } else if (!members.has(rawFrom)) {
    fields.fromUserId = 'The payer must be a member of this group.';
  } else if (rawFrom === receiverId) {
    fields.fromUserId = 'Choose another member.';
  } else {
    fromUserId = rawFrom;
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

  if (Object.keys(fields).length > 0) return { ok: false, fields };

  return { ok: true, value: { fromUserId, amountPaise } };
}
