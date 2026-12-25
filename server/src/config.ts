import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';

// Load server/.env when it exists. Real environment variables win over file values.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

/** The value passed to Express "trust proxy". false means no proxy is trusted. */
export type TrustProxySetting = false | number | string[];

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  /** Public web origins (scheme + host + port) allowed to send data changes. */
  allowedOrigins: string[];
  /** Which reverse proxies may set the client IP in X-Forwarded-For. */
  trustProxy: TrustProxySetting;
}

const VALID_ENVS = ['development', 'test', 'production'] as const;
const PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') return [];

  return raw.split(',').map((item) => {
    const value = item.trim();
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`APP_ORIGIN contains an invalid origin: "${value}".`);
    }
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== '' ||
      url.pathname !== '/' ||
      url.search !== '' ||
      url.hash !== ''
    ) {
      throw new Error(
        `APP_ORIGIN must list origins only, like https://settled.example.com. Got: "${value}".`,
      );
    }
    return url.origin;
  });
}

function isProxyEntry(entry: string): boolean {
  if (entry === '') return false;
  if (PROXY_PRESETS.has(entry.toLowerCase())) return true;

  const parts = entry.split('/');
  if (parts.length > 2) return false;

  const address = parts[0] ?? '';
  const family = isIP(address);
  if (family === 0) return false;
  if (parts.length === 1) return true;

  const prefix = parts[1] ?? '';
  if (!/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  // A /0 range would trust every address, which lets clients fake their IP.
  return bits >= 1 && bits <= (family === 4 ? 32 : 128);
}

/**
 * Reads TRUST_PROXY. Accepted values:
 * - empty or "false": trust no proxy (the default).
 * - a whole number 1 to 10: trust that many proxies at the right of the chain.
 * - "loopback", "linklocal", "uniquelocal": trusted proxy address groups.
 * - a comma-separated list of proxy IP addresses or ranges, like "10.0.0.5,10.0.0.0/24".
 */
export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = raw?.trim() ?? '';
  if (value === '' || value.toLowerCase() === 'false') return false;

  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (!Number.isInteger(hops) || hops < 1 || hops > 10) {
      throw new Error('TRUST_PROXY hop count must be a whole number from 1 to 10.');
    }
    return hops;
  }

  const entries = value.split(',').map((item) => item.trim());
  for (const entry of entries) {
    if (!isProxyEntry(entry)) {
      throw new Error(
        `TRUST_PROXY has an invalid entry: "${entry}". Use "false", a hop count from 1 to 10, "loopback", or a list of proxy IP addresses or ranges.`,
      );
    }
  }

  return entries.map((entry) =>
    PROXY_PRESETS.has(entry.toLowerCase()) ? entry.toLowerCase() : entry,
  );
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  if (!VALID_ENVS.includes(nodeEnv as (typeof VALID_ENVS)[number])) {
    throw new Error('NODE_ENV must be development, test, or production.');
  }

  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. Copy server/.env.example to server/.env and set DATABASE_URL.',
    );
  }

  const rawPort = env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3001;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535.');
  }

  return {
    nodeEnv: nodeEnv as AppConfig['nodeEnv'],
    isProduction: nodeEnv === 'production',
    port,
    databaseUrl,
    allowedOrigins: parseAllowedOrigins(env.APP_ORIGIN),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  };
}
