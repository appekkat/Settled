import {
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';

/** Local part up to 64 chars, @, handle up to 64 chars: 64 + 1 + 64 = 129. */
export const UPI_ID_MAX_LENGTH = 129;

// A UPI ID (VPA) looks like name@bank. The local part starts with a letter or
// digit and may contain letters, digits, dots, dashes and underscores. The
// handle starts with a letter and uses letters and digits.
export const UPI_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}@[a-z][a-z0-9]{1,63}$/;

export interface UpiInput {
  /** Lowercase UPI ID, or null to remove it. */
  upiId: string | null;
}

/**
 * Checks the body of PUT /api/me/upi. An empty string is not a valid ID, so
 * removing an ID is done with `{ "upiId": null }`.
 */
export function validateUpiInput(body: unknown): ValidationResult<UpiInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};
  const raw = source.upiId;

  if (raw === null) return { ok: true, value: { upiId: null } };

  if (typeof raw !== 'string') {
    fields.upiId = 'Enter a UPI ID like name@bank.';
    return { ok: false, fields };
  }

  const upiId = raw.trim().toLowerCase();
  if (upiId.length === 0) {
    fields.upiId = 'Enter a UPI ID like name@bank.';
    return { ok: false, fields };
  }
  if (upiId.length > UPI_ID_MAX_LENGTH || !UPI_ID_PATTERN.test(upiId)) {
    fields.upiId = 'Enter a valid UPI ID like name@bank.';
    return { ok: false, fields };
  }

  return { ok: true, value: { upiId } };
}
