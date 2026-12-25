import type { Request, Response } from 'express';
import { requireUser } from '../auth/current-user.js';
import type { AuthRepository, UserRecord } from '../auth/repository.js';
import { isUuid } from '../ids.js';
import type { FieldErrors } from '../validation.js';
import type { GroupDetails, GroupsRepository } from './repository.js';

export interface GroupAccess {
  group: GroupDetails;
  user: UserRecord;
}

export interface MembershipOptions {
  repository: GroupsRepository;
  authRepository: AuthRepository;
}

export function param(req: Request, name: string): string {
  const value = req.params[name];
  return typeof value === 'string' ? value : '';
}

export function sendValidationError(res: Response, fields: FieldErrors): void {
  res.status(400).json({
    error: {
      code: 'validation_error',
      message: 'Check the form and try again.',
      fields,
    },
  });
}

export function sendGroupNotFound(res: Response): void {
  res.status(404).json({
    error: { code: 'group_not_found', message: 'Group not found.' },
  });
}

/**
 * Requires a session and group membership. A missing session gets 401.
 * A signed-in person who is not in the group gets 404, so the API does not
 * reveal that the group exists.
 */
export async function requireGroupMembership(
  req: Request,
  res: Response,
  options: MembershipOptions,
): Promise<GroupAccess | null> {
  const user = await requireUser(req, res, options.authRepository);
  if (!user) return null;

  const groupId = param(req, 'groupId');
  if (!isUuid(groupId)) {
    sendGroupNotFound(res);
    return null;
  }

  const group = await options.repository.findGroupForMember(groupId, user.id);
  if (!group) {
    sendGroupNotFound(res);
    return null;
  }

  return { group, user };
}
