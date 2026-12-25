import { createHash, randomBytes } from 'node:crypto';

/** 256 bits of randomness, safe for URLs and cookies. */
export function createRandomToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
