import { hash, verify } from '@node-rs/argon2';

// Argon2id with the OWASP minimum settings: 19 MiB memory, 2 passes, 1 lane.
// @node-rs/argon2 declares its Algorithm enum as a const enum, so the value for
// Argon2id is written as the number 2 (Argon2d = 0, Argon2i = 1, Argon2id = 2).
const ARGON2_OPTIONS = {
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // A damaged or unknown hash must never let a login pass.
    return false;
  }
}
