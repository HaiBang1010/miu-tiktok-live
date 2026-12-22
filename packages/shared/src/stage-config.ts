import { z } from 'zod';

/** Overlay rules from `config/stage.json`. */
const stageConfigSchema = z.object({
  toasts: z.object({
    /** Toasts on screen at once; the rest wait in a queue. */
    maxVisible: z.number().int().positive(),
    /** How long each toast stays on screen. */
    seconds: z.number().positive(),
  }),
});
export type StageConfig = z.infer<typeof stageConfigSchema>;

/** Validates the overlay config; throws a readable error naming every invalid key. */
export function parseStageConfig(input: unknown, source = 'stage.json'): StageConfig {
  const parsed = stageConfigSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid config ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
