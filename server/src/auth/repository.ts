import type { Queryable } from '../db/queryable.js';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
}

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
}

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export class EmailTakenError extends Error {
  constructor() {
    super('Email is already registered.');
    this.name = 'EmailTakenError';
  }
}

export interface SessionRecord {
  user: UserRecord;
  expiresAt: Date;
}

export interface AuthRepository {
  createUser(input: CreateUserInput): Promise<UserRecord>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  createSession(input: CreateSessionInput): Promise<void>;
  /** Returns the user only when the session exists and has not expired. */
  findUserBySessionTokenHash(tokenHash: string): Promise<UserRecord | null>;
  /** Returns the user and expiry time only when the session exists and has not expired. */
  findSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  deleteSession(tokenHash: string): Promise<void>;
  /** The user's own UPI ID, or null when it is not set. */
  findUpiId(userId: string): Promise<string | null>;
  /** UPI IDs for the given users. Users without an ID are left out of the map. */
  findUpiIds(userIds: string[]): Promise<Map<string, string>>;
  updateUpiId(userId: string, upiId: string | null): Promise<void>;
}

export function toPublicUser(user: UserRecord): PublicUser {
  return { id: user.id, email: user.email, name: user.name };
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
}

function toUserRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}

const USER_COLUMNS = 'id, email, name, password_hash';

export function createPgAuthRepository(db: Queryable): AuthRepository {
  return {
    async createUser(input) {
      try {
        const result = await db.query(
          `INSERT INTO users (email, name, password_hash)
           VALUES ($1, $2, $3)
           RETURNING ${USER_COLUMNS}`,
          [input.email, input.name, input.passwordHash],
        );
        const row = result.rows[0] as UserRow | undefined;
        if (!row) throw new Error('User insert returned no row.');
        return toUserRecord(row);
      } catch (error) {
        if (isUniqueViolation(error)) throw new EmailTakenError();
        throw error;
      }
    },

    async findUserByEmail(email) {
      const result = await db.query(
        `SELECT ${USER_COLUMNS} FROM users WHERE email = $1`,
        [email],
      );
      const row = result.rows[0] as UserRow | undefined;
      return row ? toUserRecord(row) : null;
    },

    async createSession(input) {
      await db.query(
        `INSERT INTO sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [input.userId, input.tokenHash, input.expiresAt],
      );
    },

    async findUserBySessionTokenHash(tokenHash) {
      const result = await db.query(
        `SELECT u.id, u.email, u.name, u.password_hash
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash],
      );
      const row = result.rows[0] as UserRow | undefined;
      return row ? toUserRecord(row) : null;
    },

    async findSessionByTokenHash(tokenHash) {
      const result = await db.query(
        `SELECT u.id, u.email, u.name, u.password_hash, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [tokenHash],
      );
      const row = result.rows[0] as (UserRow & { expires_at: Date }) | undefined;
      if (!row) return null;
      return { user: toUserRecord(row), expiresAt: row.expires_at };
    },

    async findUpiId(userId) {
      const result = await db.query('SELECT upi_id FROM users WHERE id = $1', [userId]);
      const row = result.rows[0] as { upi_id: string | null } | undefined;
      return row?.upi_id ?? null;
    },

    async findUpiIds(userIds) {
      const ids = [...new Set(userIds)];
      const map = new Map<string, string>();
      if (ids.length === 0) return map;
      const result = await db.query(
        `SELECT id, upi_id FROM users
         WHERE id = ANY($1::uuid[]) AND upi_id IS NOT NULL`,
        [ids],
      );
      for (const row of result.rows as { id: string; upi_id: string }[]) {
        map.set(row.id, row.upi_id);
      }
      return map;
    },

    async updateUpiId(userId, upiId) {
      await db.query('UPDATE users SET upi_id = $2 WHERE id = $1', [userId, upiId]);
    },

    async deleteSession(tokenHash) {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
  };
}
