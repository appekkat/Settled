import { randomUUID } from 'node:crypto';
import type {
  AcceptedInvite,
  ActiveInvite,
  CreateGroupInput,
  CreateInviteInput,
  GroupDetails,
  GroupSummary,
  GroupsRepository,
  InvitePreview,
} from '../../src/groups/repository.js';
import type { FakeAuthRepository } from './fake-auth-repository.js';

interface GroupRecord {
  id: string;
  name: string;
  createdAt: Date;
}

interface MemberRecord {
  userId: string;
  joinedAt: Date;
}

interface InviteRecord {
  id: string;
  groupId: string;
  createdBy: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** In-memory repository with the same rules as the PostgreSQL one. */
export class FakeGroupsRepository implements GroupsRepository {
  private readonly groups = new Map<string, GroupRecord>();
  private readonly members = new Map<string, MemberRecord[]>();
  private readonly invites: InviteRecord[] = [];

  constructor(private readonly auth: FakeAuthRepository) {}

  async listGroupsForUser(userId: string): Promise<GroupSummary[]> {
    const result: GroupSummary[] = [];
    for (const group of this.groups.values()) {
      const members = this.members.get(group.id) ?? [];
      if (members.some((member) => member.userId === userId)) {
        result.push({
          id: group.id,
          name: group.name,
          memberCount: members.length,
          createdAt: group.createdAt,
        });
      }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  async createGroup(input: CreateGroupInput): Promise<GroupSummary> {
    const group: GroupRecord = {
      id: randomUUID(),
      name: input.name,
      createdAt: new Date(),
    };
    this.groups.set(group.id, group);
    this.members.set(group.id, [{ userId: input.userId, joinedAt: new Date() }]);
    return { id: group.id, name: group.name, memberCount: 1, createdAt: group.createdAt };
  }

  async findGroupForMember(groupId: string, userId: string): Promise<GroupDetails | null> {
    const group = this.groups.get(groupId);
    if (!group) return null;
    const members = this.members.get(groupId) ?? [];
    if (!members.some((member) => member.userId === userId)) return null;

    const details = members.flatMap((member) => {
      const user = this.auth.findUserById(member.userId);
      if (!user) return [];
      return [{ id: user.id, name: user.name, email: user.email, joinedAt: member.joinedAt }];
    });
    return { id: group.id, name: group.name, createdAt: group.createdAt, members: details };
  }

  async createInvite(input: CreateInviteInput): Promise<ActiveInvite> {
    const invite: InviteRecord = {
      id: randomUUID(),
      groupId: input.groupId,
      createdBy: input.createdBy,
      tokenHash: input.tokenHash,
      createdAt: new Date(),
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.invites.push(invite);
    return { id: invite.id, createdAt: invite.createdAt, expiresAt: invite.expiresAt };
  }

  async listActiveInvites(groupId: string): Promise<ActiveInvite[]> {
    return this.activeInvites(groupId)
      .slice()
      .reverse()
      .map((invite) => ({
        id: invite.id,
        createdAt: invite.createdAt,
        expiresAt: invite.expiresAt,
      }));
  }

  async revokeInvite(groupId: string, inviteId: string): Promise<boolean> {
    const invite = this.activeInvites(groupId).find((item) => item.id === inviteId);
    if (!invite) return false;
    invite.revokedAt = new Date();
    return true;
  }

  async findInviteByTokenHash(tokenHash: string, userId: string): Promise<InvitePreview | null> {
    const invite = this.activeInviteByHash(tokenHash);
    if (!invite) return null;
    const group = this.groups.get(invite.groupId);
    if (!group) return null;
    const members = this.members.get(group.id) ?? [];
    return {
      groupName: group.name,
      expiresAt: invite.expiresAt,
      alreadyMember: members.some((member) => member.userId === userId),
    };
  }

  async acceptInvite(tokenHash: string, userId: string): Promise<AcceptedInvite | null> {
    const invite = this.activeInviteByHash(tokenHash);
    if (!invite) return null;
    const group = this.groups.get(invite.groupId);
    if (!group) return null;

    const members = this.members.get(group.id) ?? [];
    let added = false;
    if (!members.some((member) => member.userId === userId)) {
      members.push({ userId, joinedAt: new Date() });
      this.members.set(group.id, members);
      added = true;
    }
    return { group: { id: group.id, name: group.name }, added };
  }

  /** Test helper: moves an invite's expiry into the past. */
  expireInvite(inviteId: string): void {
    const invite = this.invites.find((item) => item.id === inviteId);
    if (invite) invite.expiresAt = new Date(Date.now() - 1000);
  }

  /** Test helper: reads the stored hash of an invite. */
  storedInviteHash(inviteId: string): string | undefined {
    return this.invites.find((item) => item.id === inviteId)?.tokenHash;
  }

  /** Test helper: member user ids in join order. */
  memberIds(groupId: string): string[] {
    return (this.members.get(groupId) ?? []).map((member) => member.userId);
  }

  private activeInvites(groupId: string): InviteRecord[] {
    const now = Date.now();
    return this.invites.filter(
      (invite) =>
        invite.groupId === groupId &&
        invite.revokedAt === null &&
        invite.expiresAt.getTime() > now,
    );
  }

  private activeInviteByHash(tokenHash: string): InviteRecord | undefined {
    const now = Date.now();
    return this.invites.find(
      (invite) =>
        invite.tokenHash === tokenHash &&
        invite.revokedAt === null &&
        invite.expiresAt.getTime() > now,
    );
  }
}
