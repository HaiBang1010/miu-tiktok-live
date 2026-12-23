/** Building blocks the config schemas share. */

/** Ids that name folders or appear in config keys: lower-case words joined by single hyphens. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Whether `key` gives every item a different value. */
export const uniqueBy = <T>(items: readonly T[], key: (item: T) => unknown): boolean =>
  new Set(items.map(key)).size === items.length;
