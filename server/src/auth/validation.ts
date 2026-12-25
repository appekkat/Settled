import {
  characterCount,
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';

export const NAME_MAX_LENGTH = 80;
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function validateEmail(raw: unknown, fields: FieldErrors): string | null {
  if (typeof raw !== 'string') {
    fields.email = 'Enter your email address.';
    return null;
  }
  const email = raw.trim().toLowerCase();
  if (email.length === 0) {
    fields.email = 'Enter your email address.';
    return null;
  }
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    fields.email = 'Enter a valid email address, like name@example.com.';
    return null;
  }
  return email;
}

export function validateSignup(body: unknown): ValidationResult<SignupInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};

  const rawName = source.name;
  let name: string | null = null;
  if (typeof rawName !== 'string') {
    fields.name = 'Enter your name.';
  } else {
    const trimmed = rawName.trim();
    if (characterCount(trimmed) < 1) {
      fields.name = 'Enter your name.';
    } else if (characterCount(trimmed) > NAME_MAX_LENGTH) {
      fields.name = `Use ${NAME_MAX_LENGTH} characters or fewer for your name.`;
    } else {
      name = trimmed;
    }
  }

  const email = validateEmail(source.email, fields);

  const rawPassword = source.password;
  let password: string | null = null;
  if (typeof rawPassword !== 'string' || rawPassword.length < PASSWORD_MIN_LENGTH) {
    fields.password = `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`;
  } else if (rawPassword.length > PASSWORD_MAX_LENGTH) {
    fields.password = `Use ${PASSWORD_MAX_LENGTH} characters or fewer for your password.`;
  } else {
    password = rawPassword;
  }

  if (Object.keys(fields).length > 0 || name === null || email === null || password === null) {
    return { ok: false, fields };
  }
  return { ok: true, value: { name, email, password } };
}

export function validateLogin(body: unknown): ValidationResult<LoginInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};

  const email = validateEmail(source.email, fields);

  const rawPassword = source.password;
  let password: string | null = null;
  if (typeof rawPassword !== 'string' || rawPassword.length < 1) {
    fields.password = 'Enter your password.';
  } else if (rawPassword.length > PASSWORD_MAX_LENGTH) {
    fields.password = 'Email or password is not correct.';
  } else {
    password = rawPassword;
  }

  if (Object.keys(fields).length > 0 || email === null || password === null) {
    return { ok: false, fields };
  }
  return { ok: true, value: { email, password } };
}
