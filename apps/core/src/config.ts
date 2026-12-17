import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

export const ROOT_DIR = resolve(import.meta.dirname, '../../..');
export const CONFIG_DIR = join(ROOT_DIR, 'config');

const envSchema = z.object({
  NODE_ENV: z.string().default('development'),
  BRIDGE_MODE: z.enum(['mock', 'tiktok']).default('mock'),
  TIKTOK_USERNAME: z.string().default(''),
  SIGN_API_KEY: z.string().default(''),
  CORE_PORT: z.coerce.number().int().positive().default(4000),
  DB_PATH: z.string().default('./data/miu.db'),
});
export type Env = z.infer<typeof envSchema>;

const catIdSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);

const gameConfigSchema = z.object({
  teams: z.object({
    maxSwitchesPerSession: z.number().int().nonnegative(),
  }),
  round: z.object({
    questionSeconds: z.number().positive(),
    revealSeconds: z.number().positive(),
    intermissionSeconds: z.tuple([z.number().positive(), z.number().positive()]),
    autoAdvance: z.boolean(),
  }),
  scoring: z.object({
    correctPoints: z.number().int().nonnegative(),
    speedBonus: z.array(z.number().int().nonnegative()),
    comebackMultiplier: z.number().positive(),
  }),
  progression: z.object({
    levelBase: z.number().positive(),
    levelExponent: z.number().positive(),
    sessionWinnerBonus: z.number().nonnegative(),
  }),
  commands: z.object({
    scoreCooldownSeconds: z.number().nonnegative(),
    menuCooldownSeconds: z.number().nonnegative(),
  }),
});
export type GameConfig = z.infer<typeof gameConfigSchema>;

const catsConfigSchema = z.object({
  cats: z
    .array(
      z.object({
        id: catIdSchema,
        name: z.string().min(1),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      }),
    )
    .length(4)
    .refine((cats) => new Set(cats.map((c) => c.id)).size === 4, 'cat ids must be unique'),
});
export type CatConfig = z.infer<typeof catsConfigSchema>['cats'][number];

const bannedWordsSchema = z.object({ words: z.array(z.string().min(1)) });

export interface AppConfig {
  env: Env;
  game: GameConfig;
  cats: CatConfig[];
  bannedWords: string[];
}

function readJson<T>(file: string, schema: z.ZodType<T>): T {
  const path = join(CONFIG_DIR, file);
  const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) {
    throw new Error(`Invalid config ${path}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

export function loadConfig(): AppConfig {
  try {
    process.loadEnvFile(join(ROOT_DIR, '.env'));
  } catch {
    // No .env file: fall back to process env and defaults.
  }
  const env = envSchema.parse(process.env);
  return {
    env,
    game: readJson('game.json', gameConfigSchema),
    cats: readJson('cats.json', catsConfigSchema).cats,
    bannedWords: readJson('banned-words.json', bannedWordsSchema).words,
  };
}
