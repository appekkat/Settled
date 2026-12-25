const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for the standard 36-character UUID text form. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
