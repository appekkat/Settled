import {
  characterCount,
  isRecord,
  type FieldErrors,
  type ValidationResult,
} from '../validation.js';

export const GROUP_NAME_MAX_LENGTH = 80;

export interface GroupNameInput {
  name: string;
}

export function validateGroupName(body: unknown): ValidationResult<GroupNameInput> {
  const fields: FieldErrors = {};
  const source = isRecord(body) ? body : {};
  const rawName = source.name;

  if (typeof rawName !== 'string') {
    fields.name = 'Enter a group name.';
    return { ok: false, fields };
  }

  const name = rawName.trim();
  if (characterCount(name) < 1) {
    fields.name = 'Enter a group name.';
    return { ok: false, fields };
  }
  if (characterCount(name) > GROUP_NAME_MAX_LENGTH) {
    fields.name = `Use ${GROUP_NAME_MAX_LENGTH} characters or fewer for the group name.`;
    return { ok: false, fields };
  }

  return { ok: true, value: { name } };
}
