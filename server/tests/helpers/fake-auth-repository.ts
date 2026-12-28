import { randomUUID } from 'node:crypto';
import {
  EmailTakenError,
  type AuthRepository,
  type CreateSessionInput,
  type CreateUserInput,
  type UserRecord,
} from '../../src/auth/repository.js';

/** In-memory repository with the same rules as the PostgreSQL one. */
export class FakeAuthRepository implements AuthRepository {
  private readonly usersByEmail = new Map<string, UserRecord>();
  private readonly sessions = new Map<string, { userId: string; expiresAt: Date }>();
  private readonly upiIds = new Map<string, string>();

  async createUser(input: CreateUserInput): Promise<UserRecord> {
    if (this.usersByEmail.has(input.email)) throw new EmailTakenError();
    const user: UserRecord = {
      id: randomUUID(),
      email: input.email,
      name: input.name,
      passwordHash: input.passwordHash,
    };
    this.usersByEmail.set(user.email, user);
    return user;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.usersByEmail.get(email) ?? null;
  }

  findUserById(id: string): UserRecord | undefined {
    for (const user of this.usersByEmail.values()) {
      if (user.id === id) return user;
    }
    return undefined;
  }

  async createSession(input: CreateSessionInput): Promise<void> {
    this.sessions.set(input.tokenHash, { userId: input.userId, expiresAt: input.expiresAt });
  }

  async findUserBySessionTokenHash(tokenHash: string): Promise<UserRecord | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt.getTime() <= Date.now()) return null;
    for (const user of this.usersByEmail.values()) {
      if (user.id === session.userId) return user;
    }
    return null;
  }

  async findSessionByTokenHash(
    tokenHash: string,
  ): Promise<{ user: UserRecord; expiresAt: Date } | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt.getTime() <= Date.now()) return null;
    for (const user of this.usersByEmail.values()) {
      if (user.id === session.userId) return { user, expiresAt: session.expiresAt };
    }
    return null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async findUpiId(userId: string): Promise<string | null> {
    return this.upiIds.get(userId) ?? null;
  }

  async findUpiIds(userIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const userId of new Set(userIds)) {
      const upiId = this.upiIds.get(userId);
      if (upiId) map.set(userId, upiId);
    }
    return map;
  }

  async updateUpiId(userId: string, upiId: string | null): Promise<void> {
    if (upiId === null) this.upiIds.delete(userId);
    else this.upiIds.set(userId, upiId);
  }

  /** Test helper: moves every session expiry into the past. */
  expireAllSessions(): void {
    for (const session of this.sessions.values()) {
      session.expiresAt = new Date(Date.now() - 1000);
    }
  }

  /** Test helper: sets when one session token hash expires. */
  setSessionExpiry(tokenHash: string, expiresAt: Date): void {
    const session = this.sessions.get(tokenHash);
    if (session) session.expiresAt = expiresAt;
  }

  countUsers(): number {
    return this.usersByEmail.size;
  }

  countSessions(): number {
    return this.sessions.size;
  }

  storedUser(email: string): UserRecord | undefined {
    return this.usersByEmail.get(email);
  }

  /** Test helper: saves a UPI ID directly, like a second device would. */
  seedUpiId(userId: string, upiId: string | null): void {
    if (upiId === null) this.upiIds.delete(userId);
    else this.upiIds.set(userId, upiId);
  }
}
