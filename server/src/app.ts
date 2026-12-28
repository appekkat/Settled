import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createOriginCheck } from './auth/origin.js';
import { createPgAuthRepository } from './auth/repository.js';
import { createAuthRouter, type AuthOptions } from './auth/routes.js';
import type { TrustProxySetting } from './config.js';
import type { Queryable } from './db/queryable.js';
import { createPgExpensesRepository, type ExpensesRepository } from './expenses/repository.js';
import { createExpensesRouter } from './expenses/routes.js';
import { createPgGroupsRepository, type GroupsRepository } from './groups/repository.js';
import { createGroupsRouter, createInvitesRouter } from './groups/routes.js';
import { LiveHub } from './live/hub.js';
import { createLiveRouter } from './live/routes.js';
import { createSettlementsRouter } from './settlements/routes.js';
import { createUpiRouter } from './upi/routes.js';

export type Database = Queryable;

export interface GroupsOptions {
  repository?: GroupsRepository;
}

export interface ExpensesOptions {
  repository?: ExpensesRepository;
}

export interface AppOptions {
  db: Database;
  /** Absolute path to the built client. When set, the API also serves the web app. */
  clientDist?: string;
  logErrors?: boolean;
  /** Extra origins allowed to send requests that change data (for example behind a proxy). */
  allowedOrigins?: string[];
  /**
   * Which proxies may set the client IP with X-Forwarded-For. Keep this off or
   * limited to the proxy in front of the API, so clients cannot fake their IP.
   */
  trustProxy?: TrustProxySetting;
  /** Tests can pass their own repository, cookie flag, and rate limits. */
  auth?: Partial<AuthOptions>;
  groups?: GroupsOptions;
  expenses?: ExpensesOptions;
  /** In-memory live change hub. Tests can pass one with short timers. */
  live?: LiveHub;
}

interface RequestError extends Error {
  type?: string;
  status?: number;
}

export function createApp({
  db,
  clientDist,
  logErrors = true,
  allowedOrigins = [],
  trustProxy = false,
  auth,
  groups,
  expenses,
  live,
}: AppOptions) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(express.json({ limit: '100kb' }));
  // Every request that changes data must come from this app or a trusted origin.
  app.use('/api', createOriginCheck(allowedOrigins));

  const authRepository = auth?.repository ?? createPgAuthRepository(db);
  const groupsRepository = groups?.repository ?? createPgGroupsRepository(db);
  const expensesRepository = expenses?.repository ?? createPgExpensesRepository(db);
  const liveHub = live ?? new LiveHub();

  app.use(
    '/api/auth',
    createAuthRouter({
      ...auth,
      repository: authRepository,
      live: liveHub,
    }),
  );
  app.use(
    '/api/me/upi',
    createUpiRouter({ authRepository, groupsRepository, live: liveHub }),
  );
  app.use(
    '/api/groups',
    createExpensesRouter({
      repository: expensesRepository,
      groupsRepository,
      authRepository,
      live: liveHub,
    }),
  );
  app.use(
    '/api/groups',
    createSettlementsRouter({
      repository: expensesRepository,
      groupsRepository,
      authRepository,
      live: liveHub,
    }),
  );
  app.use(
    '/api/groups',
    createLiveRouter({ repository: groupsRepository, authRepository, hub: liveHub }),
  );
  app.use(
    '/api/groups',
    createGroupsRouter({ repository: groupsRepository, authRepository, live: liveHub }),
  );
  app.use(
    '/api/invites',
    createInvitesRouter({ repository: groupsRepository, authRepository, live: liveHub }),
  );

  app.get('/api/health', async (_req: Request, res: Response) => {
    try {
      await db.query('SELECT 1');
      res.status(200).json({ status: 'ok', database: 'ok' });
    } catch (error) {
      if (logErrors) console.error('Health check failed:', error);
      res.status(503).json({ status: 'error', database: 'unavailable' });
    }
  });

  // Unknown API routes always return JSON, never the web app.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: { code: 'not_found', message: 'API route not found.' },
    });
  });

  const indexFile = clientDist ? join(clientDist, 'index.html') : undefined;
  if (clientDist && indexFile && existsSync(indexFile)) {
    app.use(express.static(clientDist, { index: false }));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || !req.accepts('html')) {
        next();
        return;
      }
      res.sendFile(indexFile);
    });
  }

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: { code: 'not_found', message: 'Route not found.' },
    });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const requestError = error as RequestError;

    if (requestError?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: { code: 'invalid_json', message: 'Request body must be valid JSON.' },
      });
      return;
    }

    if (requestError?.type === 'entity.too.large') {
      res.status(413).json({
        error: { code: 'body_too_large', message: 'Request body is too large.' },
      });
      return;
    }

    if (logErrors) console.error('Unhandled error:', error);
    res.status(500).json({
      error: { code: 'internal_error', message: 'Something went wrong. Try again.' },
    });
  });

  return app;
}
