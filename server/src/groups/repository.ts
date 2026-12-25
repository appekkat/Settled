import type { Queryable } from '../db/queryable.js';

/** Invite links stay valid for 7 days after they are created. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface GroupSummary {
  id: string;
  name: string;
  memberCount: number;
  createdAt: Date;
}

export interface GroupMember {
  id: string;
  name: string;
  email: string;
  joinedAt: Date;
}

export interface GroupDetails {
  id: string;
  name: string;
  createdAt: Date;
  members: GroupMember[];
}

export interface ActiveInvite {
  id: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface InvitePreview {
  groupName: string;
  expiresAt: Date;
  alreadyMember: boolean;
}

export interface AcceptedInvite {
  group: { id: string; name: string };
  added: boolean;
}

export interface CreateGroupInput {
  name: string;
  userId: string;
}

export interface CreateInviteInput {
  groupId: string;
  createdBy: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface GroupsRepository {
  listGroupsForUser(userId: string): Promise<GroupSummary[]>;
  /** Creates the group and adds the creator as its first member. */
  createGroup(input: CreateGroupInput): Promise<GroupSummary>;
  /** Returns the group with its members only when userId belongs to the group. */
  findGroupForMember(groupId: string, userId: string): Promise<GroupDetails | null>;
  createInvite(input: CreateInviteInput): Promise<ActiveInvite>;
  listActiveInvites(groupId: string): Promise<ActiveInvite[]>;
  /** Revokes an active invite. Returns false when it is missing, expired, or already revoked. */
  revokeInvite(groupId: string, inviteId: string): Promise<boolean>;
  /** Returns the group name when the token belongs to an active invite. */
  findInviteByTokenHash(tokenHash: string, userId: string): Promise<InvitePreview | null>;
  /** Adds the user to the group when the token belongs to an active invite. */
  acceptInvite(tokenHash: string, userId: string): Promise<AcceptedInvite | null>;
}

interface GroupSummaryRow {
  id: string;
  name: string;
  member_count: number | string;
  created_at: Date;
}

interface GroupRow {
  id: string;
  name: string;
  created_at: Date;
}

interface MemberRow {
  id: string;
  name: string;
  email: string;
  joined_at: Date;
}

interface InviteRow {
  id: string;
  created_at: Date;
  expires_at: Date;
}

interface InvitePreviewRow {
  group_name: string;
  expires_at: Date;
  already_member: boolean;
}

interface AcceptedInviteRow {
  id: string;
  name: string;
  added: boolean;
}

export function createPgGroupsRepository(db: Queryable): GroupsRepository {
  return {
    async listGroupsForUser(userId) {
      const result = await db.query(
        `SELECT g.id, g.name, g.created_at,
                (SELECT count(*)::int FROM group_members m WHERE m.group_id = g.id) AS member_count
         FROM group_members gm
         JOIN groups g ON g.id = gm.group_id
         WHERE gm.user_id = $1
         ORDER BY gm.joined_at DESC, g.name ASC`,
        [userId],
      );
      return (result.rows as GroupSummaryRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        memberCount: Number(row.member_count),
        createdAt: row.created_at,
      }));
    },

    async createGroup(input) {
      // One statement, so the group and its first member are saved together or not at all.
      const result = await db.query(
        `WITH new_group AS (
           INSERT INTO groups (name)
           VALUES ($1)
           RETURNING id, name, created_at
         ), new_member AS (
           INSERT INTO group_members (group_id, user_id)
           SELECT id, $2 FROM new_group
           RETURNING group_id
         )
         SELECT g.id, g.name, g.created_at
         FROM new_group g
         JOIN new_member m ON m.group_id = g.id`,
        [input.name, input.userId],
      );
      const row = result.rows[0] as GroupRow | undefined;
      if (!row) throw new Error('Group insert returned no row.');
      return { id: row.id, name: row.name, memberCount: 1, createdAt: row.created_at };
    },

    async findGroupForMember(groupId, userId) {
      const groupResult = await db.query(
        `SELECT g.id, g.name, g.created_at
         FROM groups g
         JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $2
         WHERE g.id = $1`,
        [groupId, userId],
      );
      const group = groupResult.rows[0] as GroupRow | undefined;
      if (!group) return null;

      const membersResult = await db.query(
        `SELECT u.id, u.name, u.email, gm.joined_at
         FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = $1
         ORDER BY gm.joined_at ASC, u.id ASC`,
        [groupId],
      );
      const members = (membersResult.rows as MemberRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        joinedAt: row.joined_at,
      }));
      return { id: group.id, name: group.name, createdAt: group.created_at, members };
    },

    async createInvite(input) {
      const result = await db.query(
        `INSERT INTO group_invites (group_id, created_by, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, created_at, expires_at`,
        [input.groupId, input.createdBy, input.tokenHash, input.expiresAt],
      );
      const row = result.rows[0] as InviteRow | undefined;
      if (!row) throw new Error('Invite insert returned no row.');
      return { id: row.id, createdAt: row.created_at, expiresAt: row.expires_at };
    },

    async listActiveInvites(groupId) {
      const result = await db.query(
        `SELECT id, created_at, expires_at
         FROM group_invites
         WHERE group_id = $1 AND revoked_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC, id DESC`,
        [groupId],
      );
      return (result.rows as InviteRow[]).map((row) => ({
        id: row.id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      }));
    },

    async revokeInvite(groupId, inviteId) {
      const result = await db.query(
        `UPDATE group_invites
         SET revoked_at = now()
         WHERE id = $1 AND group_id = $2 AND revoked_at IS NULL AND expires_at > now()
         RETURNING id`,
        [inviteId, groupId],
      );
      return result.rows.length > 0;
    },

    async findInviteByTokenHash(tokenHash, userId) {
      const result = await db.query(
        `SELECT g.name AS group_name, gi.expires_at,
                EXISTS (
                  SELECT 1 FROM group_members gm
                  WHERE gm.group_id = gi.group_id AND gm.user_id = $2
                ) AS already_member
         FROM group_invites gi
         JOIN groups g ON g.id = gi.group_id
         WHERE gi.token_hash = $1 AND gi.revoked_at IS NULL AND gi.expires_at > now()`,
        [tokenHash, userId],
      );
      const row = result.rows[0] as InvitePreviewRow | undefined;
      if (!row) return null;
      return {
        groupName: row.group_name,
        expiresAt: row.expires_at,
        alreadyMember: row.already_member,
      };
    },

    async acceptInvite(tokenHash, userId) {
      // Adds the member and reads the group in one statement. Joining twice is safe.
      const result = await db.query(
        `WITH active_invite AS (
           SELECT id, group_id
           FROM group_invites
           WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
         ), inserted AS (
           INSERT INTO group_members (group_id, user_id)
           SELECT ai.group_id, $2 FROM active_invite ai
           ON CONFLICT (group_id, user_id) DO NOTHING
           RETURNING group_id
         )
         SELECT g.id, g.name, EXISTS (SELECT 1 FROM inserted) AS added
         FROM active_invite ai
         JOIN groups g ON g.id = ai.group_id`,
        [tokenHash, userId],
      );
      const row = result.rows[0] as AcceptedInviteRow | undefined;
      if (!row) return null;
      return { group: { id: row.id, name: row.name }, added: row.added };
    },
  };
}
