const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when `value` can be a row id. Ids from URLs are checked first, so a bad one reads as not found. */
export function isUuid(value: string) {
  return UUID_PATTERN.test(value);
}
