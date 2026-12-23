import { join, resolve } from 'node:path';
import { parseConfig, type AudioConfig, type CatManifestEntry, type GiftCatalog } from '@miu/shared';
import { readAudioConfig, readCatManifest, readConfigFile, readGiftCatalog } from '@miu/shared/config-files';
import { z } from 'zod';

export const ROOT_DIR = resolve(import.meta.dirname, '../../..');

const envSchema = z
  .object({
    NODE_ENV: z.string().default('development'),
    BRIDGE_MODE: z.enum(['mock', 'tiktok']).default('mock'),
    /** The channel the tiktok bridge reads, without the leading @. */
    TIKTOK_USERNAME: z
      .string()
      .default('')
      .transform((name) => name.trim().replace(/^@/, '')),
    /** Optional signing API key; it only raises the signing server's rate limits. */
    SIGN_API_KEY: z
      .string()
      .default('')
      .transform((key) => key.trim()),
    CORE_PORT: z.coerce.number().int().positive().default(4000),
    DB_PATH: z.string().default('./data/miu.db'),
    /** Writes every live event the bridge emits to data/recordings/ as JSON lines. */
    RECORD_LIVE: z
      .enum(['0', '1', 'false', 'true'])
      .default('0')
      .transform((flag) => flag === '1' || flag === 'true'),
    /** A recording the mock bridge replays at startup, relative to the repo root. */
    REPLAY_FILE: z
      .string()
      .default('')
      .transform((path) => path.trim()),
    /** How many times faster than recorded the replay runs (1 keeps the original pace). */
    REPLAY_SPEED: z.coerce.number().positive().default(1),
  })
  .superRefine((env, ctx) => {
    if (env.BRIDGE_MODE === 'tiktok' && env.TIKTOK_USERNAME === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['TIKTOK_USERNAME'],
        message: 'TIKTOK_USERNAME is required with BRIDGE_MODE=tiktok',
      });
    }
    if (env.BRIDGE_MODE !== 'mock' && env.REPLAY_FILE !== '') {
      ctx.addIssue({
        code: 'custom',
        path: ['REPLAY_FILE'],
        message: 'REPLAY_FILE only works with BRIDGE_MODE=mock',
      });
    }
    if (env.RECORD_LIVE && env.REPLAY_FILE !== '') {
      ctx.addIssue({
        code: 'custom',
        path: ['RECORD_LIVE'],
        message: 'RECORD_LIVE=1 cannot be combined with REPLAY_FILE: it would record the replayed events again',
      });
    }
  });
export type Env = z.infer<typeof envSchema>;

/** Validates the process env; throws a readable error naming every invalid key. */
export function parseEnv(input: unknown): Env {
  return parseConfig(envSchema, input, 'env');
}

const bridgeConfigSchema = z.object({
  /**
   * Wait before each reconnect attempt of the tiktok bridge, in order; the last
   * wait repeats for every later attempt.
   */
  reconnectDelaysSeconds: z.tuple([z.number().positive()], z.number().positive()),
  /** Reconnect attempts before the bridge gives up and waits for the host's "Kết nối lại". */
  maxReconnectAttempts: z.number().int().positive(),
  /** A gift streak with no update for this long is closed with its last repeat count. */
  giftStreakTimeoutSeconds: z.number().positive(),
});
export type BridgeConfig = z.infer<typeof bridgeConfigSchema>;

/** Validates the bridge settings; throws a readable error naming every invalid key. */
export function parseBridgeConfig(input: unknown, source = 'bridge.json'): BridgeConfig {
  return parseConfig(bridgeConfigSchema, input, source);
}

export function readBridgeConfig(): BridgeConfig {
  return readConfigFile(ROOT_DIR, 'bridge.json', parseBridgeConfig);
}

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
  /** Care actions: what a cat does with an item from a gift. */
  care: z.object({
    /** Care actions one cat can have waiting; a gift beyond this is still stored and thanked. */
    maxQueuedActions: z.number().int().positive(),
    /** How long one care action (or a room event's dance) plays. */
    actionSeconds: z.number().positive(),
  }),
});
export type GameConfig = z.infer<typeof gameConfigSchema>;

/** The fields the game engine needs from a cat manifest entry. */
export type CatConfig = Pick<CatManifestEntry, 'id' | 'name' | 'color' | 'outfits'>;

const bannedWordsSchema = z.object({ words: z.array(z.string().min(1)) });

export interface AppConfig {
  env: Env;
  game: GameConfig;
  bridge: BridgeConfig;
  cats: CatManifestEntry[];
  audio: AudioConfig;
  /** Items (`config/items.json`) and gift rules (`config/gifts.json`). */
  gifts: GiftCatalog;
  bannedWords: string[];
}

/** Validates game rules; throws a readable error naming every invalid key. */
export function parseGameConfig(input: unknown, source = 'game.json'): GameConfig {
  return parseConfig(gameConfigSchema, input, source);
}

export function readGameConfig(): GameConfig {
  return readConfigFile(ROOT_DIR, 'game.json', parseGameConfig);
}

const parseBannedWords = (input: unknown, source: string) => parseConfig(bannedWordsSchema, input, source);

export function loadConfig(): AppConfig {
  try {
    process.loadEnvFile(join(ROOT_DIR, '.env'));
  } catch {
    // No .env file: fall back to process env and defaults.
  }
  const env = parseEnv(process.env);
  return {
    env,
    game: readGameConfig(),
    bridge: readBridgeConfig(),
    cats: readCatManifest(ROOT_DIR),
    // Core only uses the audio defaults: the host's music switch and master volume.
    audio: readAudioConfig(ROOT_DIR),
    gifts: readGiftCatalog(ROOT_DIR),
    bannedWords: readConfigFile(ROOT_DIR, 'banned-words.json', parseBannedWords).words,
  };
}
