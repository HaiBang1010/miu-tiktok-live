import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { catManifestSchema, parseAudioConfig, type AudioConfig, type CatManifestEntry } from '@miu/shared';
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

const gameConfigSchema = z.object({
  teams: z.object({
    maxSwitchesPerSession: z.number().int().nonnegative(),
    /** A team member counts as active if they commented within this window. */
    activeTeamMemberWindowSeconds: z.number().positive().default(180),
  }),
  round: z.object({
    /** Length of the answer window (the `answering` state). */
    answeringSeconds: z.number().positive(),
    revealSeconds: z.number().positive(),
    /** Length of the `celebrate` state: the round winner's dance clip. */
    celebrateSeconds: z.number().positive().default(6),
    /** Shortest and longest intermission; each intermission picks a length in between. */
    intermissionSeconds: z
      .tuple([z.number().positive(), z.number().positive()])
      .refine(([min, max]) => min <= max, 'the shortest intermission must not exceed the longest'),
    autoAdvance: z.boolean(),
    /** Guesses a team member gets on a fill-in question. */
    fillInMaxGuesses: z.number().int().positive().default(3),
    /** Fill-in answers at least this long (after normalisation) tolerate one typo. */
    fillInTypoMinLength: z.number().int().positive().default(6),
  }),
  session: z
    .object({
      /** Session progress is written to the database every N rounds (and at End). */
      checkpointIntervalRounds: z.number().int().positive().default(3),
      /** How long the session result stays on screen after End before returning to idle. */
      summarySeconds: z.number().positive().default(20),
    })
    .prefault({}),
  questions: z
    .object({
      /** A question used within this many days is not picked again while others remain. */
      repeatWindowDays: z.number().int().nonnegative().default(7),
      /**
       * Longest prompt (characters) that fits three lines at the smallest question size.
       * The question's text box is 688px wide (the 872px content zone minus the panel's
       * 2×24px padding and the 136px kept for the ring countdown); at a budget of 0.625em
       * per character, a 44px line holds 25 characters.
       */
      maxPromptLength: z.number().int().positive().default(75),
    })
    .prefault({}),
  scoring: z.object({
    correctPoints: z.number().int().nonnegative(),
    speedBonus: z.array(z.number().int().nonnegative()),
    comebackMultiplier: z.number().positive(),
  }),
  progression: z.object({
    levelBase: z.number().positive(),
    levelExponent: z.number().positive(),
    sessionWinnerBonus: z.number().nonnegative(),
    /** UTC offset (hours) of the weekly leaderboard reset, Monday 00:00. Vietnam is +7. */
    weeklyResetUtcOffsetHours: z.number().min(-12).max(14).default(7),
  }),
  commands: z.object({
    scoreCooldownSeconds: z.number().nonnegative(),
    menuCooldownSeconds: z.number().nonnegative(),
  }),
});
export type GameConfig = z.infer<typeof gameConfigSchema>;

/** The fields the game engine needs from a cat manifest entry. */
export type CatConfig = Pick<CatManifestEntry, 'id' | 'name' | 'color' | 'states'>;

const bannedWordsSchema = z.object({ words: z.array(z.string().min(1)) });

export interface AppConfig {
  env: Env;
  game: GameConfig;
  cats: CatManifestEntry[];
  audio: AudioConfig;
  bannedWords: string[];
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown, source: string): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid config ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

/** Reads a config file as JSON, not yet validated. */
function readRawJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`Invalid config ${path}: ${(error as Error).message}`, { cause: error });
  }
}

function readJson<T>(file: string, schema: z.ZodType<T>): T {
  const path = join(CONFIG_DIR, file);
  return parseOrThrow(schema, readRawJson(path), path);
}

/** Validates game rules; throws a readable error naming every invalid key. */
export function parseGameConfig(input: unknown, source = 'game.json'): GameConfig {
  return parseOrThrow(gameConfigSchema, input, source);
}

export function readGameConfig(): GameConfig {
  return readJson('game.json', gameConfigSchema);
}

/** Validates the cat manifest; throws a readable error naming every invalid key. */
export function parseCatsConfig(input: unknown, source = 'cats.json'): CatManifestEntry[] {
  return parseOrThrow(catManifestSchema, input, source).cats;
}

export function readCatsConfig(): CatManifestEntry[] {
  return readJson('cats.json', catManifestSchema).cats;
}

/** The audio config; core only uses its defaults for the host's music switch and master volume. */
export function readAudioConfig(): AudioConfig {
  const path = join(CONFIG_DIR, 'audio.json');
  return parseAudioConfig(readRawJson(path), path);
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
    game: readGameConfig(),
    cats: readCatsConfig(),
    audio: readAudioConfig(),
    bannedWords: readJson('banned-words.json', bannedWordsSchema).words,
  };
}
