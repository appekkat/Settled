import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { LiveHub } from '../live/hub.js';
import type { FieldErrors } from '../validation.js';
import { findSessionUser } from './current-user.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  EmailTakenError,
  toPublicUser,
  type AuthRepository,
  type UserRecord,
} from './repository.js';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  clearSessionCookie,
  createSessionToken,
  hashSessionToken,
  readCookie,
  setSessionCookie,
} from './sessions.js';
import { validateLogin, validateSignup } from './validation.js';

export interface RateLimitRule {
  windowMs: number;
  limit: number;
}

export interface AuthRateLimits {
  signup: RateLimitRule;
  login: RateLimitRule;
}

export interface AuthOptions {
  repository: AuthRepository;
  /** Set to true in production so the cookie is sent over HTTPS only. */
  cookieSecure?: boolean;
  rateLimits?: Partial<AuthRateLimits>;
  /** Used to close open live streams when the session logs out. */
  live?: LiveHub;
}

export const DEFAULT_RATE_LIMITS: AuthRateLimits = {
  signup: { windowMs: 60 * 60 * 1000, limit: 10 }, // 10 sign-ups per hour per IP
  login: { windowMs: 15 * 60 * 1000, limit: 10 }, // 10 logins per 15 minutes per IP
};

// Used to keep the login time similar when the email is not registered.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$xjCCzqfPI0zdKYaPk4P2Yg$B3tBX8JS0KAWAFFhrr64xl4/u0/t0FqKivmY+LiibOg';

function sendValidationError(res: Response, fields: FieldErrors): void {
  res.status(400).json({
    error: {
      code: 'validation_error',
      message: 'Check the form and try again.',
      fields,
    },
  });
}

function sendInvalidCredentials(res: Response): void {
  res.status(401).json({
    error: {
      code: 'invalid_credentials',
      message: 'Email or password is not correct.',
    },
  });
}

function createLimiter(rule: RateLimitRule) {
  return rateLimit({
    windowMs: rule.windowMs,
    limit: rule.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'rate_limited',
          message: 'Too many attempts. Wait a few minutes and try again.',
        },
      });
    },
  });
}

async function startSession(
  repository: AuthRepository,
  res: Response,
  userId: string,
  cookieSecure: boolean,
): Promise<void> {
  const token = createSessionToken();
  await repository.createSession({
    userId,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  setSessionCookie(res, token, cookieSecure);
}

export function createAuthRouter({
  repository,
  cookieSecure = false,
  rateLimits,
  live,
}: AuthOptions) {
  const limits = { ...DEFAULT_RATE_LIMITS, ...rateLimits };
  const signupLimiter = createLimiter(limits.signup);
  const loginLimiter = createLimiter(limits.login);
  const router = Router();

  router.post('/signup', signupLimiter, async (req: Request, res: Response) => {
    const parsed = validateSignup(req.body);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const passwordHash = await hashPassword(parsed.value.password);
    let user: UserRecord;
    try {
      user = await repository.createUser({
        email: parsed.value.email,
        name: parsed.value.name,
        passwordHash,
      });
    } catch (error) {
      if (error instanceof EmailTakenError) {
        res.status(409).json({
          error: {
            code: 'email_taken',
            message: 'An account with this email already exists. Sign in instead.',
            fields: { email: 'This email is already registered.' },
          },
        });
        return;
      }
      throw error;
    }

    await startSession(repository, res, user.id, cookieSecure);
    res.status(201).json({ user: toPublicUser(user) });
  });

  router.post('/login', loginLimiter, async (req: Request, res: Response) => {
    const parsed = validateLogin(req.body);
    if (!parsed.ok) {
      sendValidationError(res, parsed.fields);
      return;
    }

    const user = await repository.findUserByEmail(parsed.value.email);
    const passwordOk = await verifyPassword(
      user ? user.passwordHash : DUMMY_PASSWORD_HASH,
      parsed.value.password,
    );
    if (!user || !passwordOk) {
      sendInvalidCredentials(res);
      return;
    }

    await startSession(repository, res, user.id, cookieSecure);
    res.status(200).json({ user: toPublicUser(user) });
  });

  router.get('/me', async (req: Request, res: Response) => {
    const user = await findSessionUser(req, repository);
    if (!user) {
      res.status(401).json({
        error: { code: 'unauthenticated', message: 'Sign in to continue.' },
      });
      return;
    }
    res.status(200).json({ user: toPublicUser(user) });
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const token = readCookie(req, SESSION_COOKIE_NAME);
    if (token) {
      const tokenHash = hashSessionToken(token);
      await repository.deleteSession(tokenHash);
      live?.closeSession(tokenHash);
    }
    clearSessionCookie(res, cookieSecure);
    res.status(204).end();
  });

  return router;
}
