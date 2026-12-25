import type { Request, Response } from 'express';
import type { AuthRepository, UserRecord } from './repository.js';
import { SESSION_COOKIE_NAME, hashSessionToken, readCookie } from './sessions.js';

export async function findSessionUser(
  req: Request,
  repository: AuthRepository,
): Promise<UserRecord | null> {
  const token = readCookie(req, SESSION_COOKIE_NAME);
  if (!token) return null;
  return repository.findUserBySessionTokenHash(hashSessionToken(token));
}

/**
 * Returns the signed-in user. When there is no valid session it sends 401 and
 * returns null, so the caller can stop.
 */
export async function requireUser(
  req: Request,
  res: Response,
  repository: AuthRepository,
): Promise<UserRecord | null> {
  const user = await findSessionUser(req, repository);
  if (!user) {
    res.status(401).json({
      error: { code: 'unauthenticated', message: 'Sign in to continue.' },
    });
    return null;
  }
  return user;
}
