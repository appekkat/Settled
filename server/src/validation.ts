export interface FieldErrors {
  [field: string]: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; fields: FieldErrors };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function characterCount(value: string): number {
  return Array.from(value).length;
}
