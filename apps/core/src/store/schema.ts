import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// Tables follow section 5 of the design doc. Every timestamp is epoch ms.
// Home and menu tables arrive with their features (weeks 5–6).

/** A player is known by their TikTok user id; the nickname can change. */
export const players = sqliteTable('players', {
  userId: text('user_id').primaryKey(),
  nickname: text('nickname').notNull(),
  avatarUrl: text('avatar_url'),
  expTotal: integer('xp_total').notNull().default(0),
  expWeek: integer('xp_week').notNull().default(0),
  /** The week `expWeek` belongs to: the date (YYYY-MM-DD) of its Monday in UTC+7; null until the first session. */
  expWeekKey: text('xp_week_key'),
  firstSeen: integer('first_seen').notNull(),
  lastSeen: integer('last_seen').notNull(),
});

/** Long-lived state of the four cats, including the three needs bars. */
export const cats = sqliteTable('cats', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  level: integer('level').notNull().default(1),
  exp: integer('xp').notNull().default(0),
  outfitId: text('outfit_id'),
  full: integer('full').notNull().default(100),
  fun: integer('fun').notNull().default(100),
  clean: integer('clean').notNull().default(100),
});

/** One session per play-through; `endedAt` stays null until the host presses End. */
export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
});

/** The session winners, written at End; tied teams share the win, so a session can have several. */
export const sessionWinners = sqliteTable(
  'session_winners',
  {
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id),
    catId: integer('cat_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.catId] })],
);

/** A player's team within one session. */
export const memberships = sqliteTable(
  'memberships',
  {
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id),
    userId: text('user_id').notNull(),
    catId: integer('cat_id').notNull(),
    switches: integer('switches').notNull().default(0),
    joinedAt: integer('joined_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.userId] })],
);

/**
 * The question bank. Approved question files are upserted here at startup;
 * only `approved = 1` rows are playable. `choices` and `aliases` are JSON
 * arrays, null when the question kind has none.
 */
export const questions = sqliteTable('questions', {
  id: text('id').primaryKey(),
  topic: text('topic').notNull(),
  kind: text('kind').notNull(),
  prompt: text('prompt').notNull(),
  choices: text('choices', { mode: 'json' }).$type<string[]>(),
  answer: text('answer').notNull(),
  aliases: text('aliases', { mode: 'json' }).$type<string[]>(),
  difficulty: integer('difficulty'),
  approved: integer('approved', { mode: 'boolean' }).notNull().default(true),
  timesUsed: integer('times_used').notNull().default(0),
  /** When a round last used this question; drives the repeat window. */
  lastUsedAt: integer('last_used_at'),
});

/** One use of a question within a session. */
export const rounds = sqliteTable(
  'rounds',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id),
    /** 1-based round number within the session. */
    number: integer('number').notNull(),
    questionId: text('question_id')
      .notNull()
      .references(() => questions.id),
    openedAt: integer('opened_at').notNull(),
    closedAt: integer('closed_at'),
    winnerCatId: integer('winner_cat_id'),
    /** Round score per team (JSON object keyed by cat id); null until a checkpoint or End stores the round. */
    teamScores: text('team_scores', { mode: 'json' }).$type<Record<string, number>>(),
    /** End came before the round finished: it earns no points and has no answers stored. */
    discarded: integer('discarded', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [uniqueIndex('rounds_session_number').on(t.sessionId, t.number)],
);

/** Every answer (or fill-in guess), kept to review and tune the rules. */
export const answers = sqliteTable(
  'answers',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    roundId: integer('round_id')
      .notNull()
      .references(() => rounds.id),
    userId: text('user_id').notNull(),
    catId: integer('cat_id').notNull(),
    text: text('text').notNull(),
    correct: integer('correct', { mode: 'boolean' }).notNull(),
    points: integer('points').notNull().default(0),
    latencyMs: integer('latency_ms').notNull(),
  },
  (t) => [index('answers_round').on(t.roundId)],
);

/**
 * Every finished gift streak, including gifts from viewers without a team
 * (no cat, no item). `diamonds` is per gift; the streak total is
 * `diamonds × repeat_count`. Gifts never touch points or EXP.
 */
export const gifts = sqliteTable(
  'gifts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** Null for a gift sent while no session is running. */
    sessionId: integer('session_id').references(() => sessions.id),
    userId: text('user_id').notNull(),
    giftName: text('gift_name').notNull(),
    giftId: integer('gift_id').notNull(),
    repeatCount: integer('repeat_count').notNull(),
    diamonds: integer('diamonds').notNull(),
    /** The giver's team when the streak ended; null when they had none. */
    catId: integer('cat_id'),
    /** Null when the giver had no team. */
    itemId: text('item_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('gifts_session').on(t.sessionId), index('gifts_user').on(t.userId)],
);

/** Raw event journal for debugging. */
export const eventLog = sqliteTable(
  'event_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ts: integer('ts').notNull(),
    type: text('type').notNull(),
    payload: text('payload', { mode: 'json' }).notNull(),
  },
  (t) => [index('event_log_ts').on(t.ts)],
);
