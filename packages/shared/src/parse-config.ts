import { z } from 'zod';

/**
 * Validates a config file's content against its schema; throws a readable
 * error naming the source and every invalid key.
 */
export function parseConfig<T>(schema: z.ZodType<T>, input: unknown, source: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid config ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
