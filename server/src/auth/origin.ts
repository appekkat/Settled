import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Blocks requests that change data when the Origin header is missing or does
 * not match the request host or one of the allowed origins.
 *
 * The request host check works when the web app and API share an origin.
 * allowedOrigins covers setups where a proxy changes the Host header, such as
 * a preview link or a hosted deployment with a separate public URL.
 */
export function createOriginCheck(allowedOrigins: readonly string[] = []) {
  const allowed = new Set(allowedOrigins);

  return function checkOrigin(req: Request, res: Response, next: NextFunction): void {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const origin = req.get('origin');
    if (origin) {
      let parsed: URL | null = null;
      try {
        parsed = new URL(origin);
      } catch {
        parsed = null;
      }

      if (parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
        const host = req.get('host');
        if ((host && parsed.host === host) || allowed.has(parsed.origin)) {
          next();
          return;
        }
      }
    }

    res.status(403).json({
      error: {
        code: 'invalid_origin',
        message: 'This request must come from the Settled app.',
      },
    });
  };
}
