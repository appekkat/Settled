import type { Request, Response } from 'express';
import { createRandomToken, sha256Hex } from '../tokens.js';

export const SESSION_COOKIE_NAME = 'settled_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Creates a random token for the cookie. Only its hash is stored in the database. */
export function createSessionToken(): string {
  return createRandomToken();
}

export function hashSessionToken(token: string): string {
  return sha256Hex(token);
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;

  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;

    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

const COOKIE_FLAGS = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
} as const;

export function setSessionCookie(res: Response, token: string, secure: boolean): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...COOKIE_FLAGS,
    secure,
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie(SESSION_COOKIE_NAME, { ...COOKIE_FLAGS, secure });
}
