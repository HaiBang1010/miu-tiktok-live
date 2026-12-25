import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { byTeam, isCatId, type CatId } from '@miu/shared';
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { questionSchema, type Question } from '../questions/types.js';
import type { QuestionUsage } from '../questions/picking.js';
import { addPlayerExp } from '../game/progression.js';
import type { CorrectAnswer } from '../game/head-keepers.js';
import * as schema from './schema.js';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../drizzle');

export interface RoundRecord {
  sessionId: number;
  /** 1-based round number within the session. */
  number: number;
  questionId: string;
  openedAt: number;
}

/** A cat's lasting progress. */
export interface CatProgress {
  id: CatId;
  exp: number;
  level: number;
}

/** One answer (or fill-in guess) to a round. */
export interface AnswerRecord {
  userId: string;
  /** The team the player belonged to when answering. */
  catId: CatId;
  /** The comment as the player wrote it. */
  text: string;
  correct: boolean;
  points: number;
  /** Time from the round opening to the answer. */
  latencyMs: number;
}

/** A round played to the end (through to intermission). */
export interface CompletedRound {
  number: number;
  closedAt: number;
  winnerCatId: CatId | null;
  /** Round score per team; the session score is their sum over the session's rounds. */
  teamScores: Record<CatId, number>;
  answers: AnswerRecord[];
}

export interface MembershipRecord {
  userId: string;
  catId: CatId;
  switches: number;
  joinedAt: number;
}

/** A player as seen in the session, with the nickname they last used. */
export interface PlayerSighting {
  userId: string;
  nickname: string;
  firstSeenAt: number;
  lastSeenAt: number;
}

/**
 * A running session's progress so far. Writing it again replaces what an
 * earlier write stored, so a checkpoint and End can write the same session.
 */
export interface SessionProgress {
  sessionId: number;
  /** Every round played to the end so far. */
  rounds: CompletedRound[];
  /** Rounds that End cut short; they keep their row but count for nothing. */
  discardedRounds: number[];
  memberships: MembershipRecord[];
  players: PlayerSighting[];
}

/** What End adds to the session's last progress write. */
export interface SessionEnding {
  endedAt: number;
  winnerCatIds: CatId[];
  /** Every cat's progress after this session's EXP. */
  cats: CatProgress[];
  /** Player EXP gained in the session: the points each player earned. */
  playerExp: { userId: string; gain: number }[];
  /** The weekly leaderboard week the session counts for (the week it started). */
  weekKey: string;
}

/**
 * A session that was never ended, as its last checkpoint stored it. Resume
 * and End after a restart build on this.
 */
export interface SessionCheckpoint {
  sessionId: number;
  startedAt: number;
  /** Rounds the last checkpoint stored, by number (1, 2, …). */
  rounds: CompletedRound[];
  /** Rounds opened after the last checkpoint: their play was lost. */
  lostRounds: number[];
  memberships: MembershipRecord[];
  /** Stored nickname of every player recorded in the session, by user id (raw, never shown unsanitised). */
  nicknames: Map<string, string>;
}

/** One finished gift streak as stored; see the `gifts` table. */
export interface GiftRecord {
  /** Null for a gift sent while no session is running. */
  sessionId: number | null;
  userId: string;
  giftName: string;
  giftId: number;
  repeatCount: number;
  /** Diamonds per gift; the streak total is `diamonds × repeatCount`. */
  diamonds: number;
  /** The giver's team when the streak ended; null when they had none. */
  catId: CatId | null;
  /** The item the gift became; null when the giver had no team. */
  itemId: string | null;
  createdAt: number;
}

export interface StoredGift extends GiftRecord {
  id: number;
}

/**
 * What GameEngine needs from persistence. Kept narrow so the engine never
 * sees SQL.
 */
export interface GameStore {
  /** Stored progress of the given cats, creating a fresh row for any cat not stored yet. */
  loadCats(cats: readonly { id: CatId; name: string }[]): CatProgress[];
  /** Records a new session and returns its id. */
  startSession(startedAt: number): number;
  /** Records an opened round; its question counts as used from `openedAt`. */
  recordRound(round: RoundRecord): void;
  /**
   * Writes the session's rounds, answers, memberships and players in one
   * transaction. With `ending` (at End) the same transaction also closes the
   * session with its winners and applies cat and player EXP.
   */
  saveSession(progress: SessionProgress, ending?: SessionEnding): void;
  /** The latest session without an end time, as of its last checkpoint; undefined when every session ended. */
  unfinishedSession(): SessionCheckpoint | undefined;
  /** Deletes the session's given rounds and their answers, so resumed play can number rounds from there. */
  dropRounds(sessionId: number, numbers: readonly number[]): void;
  /** Stores a finished gift streak. */
  recordGift(gift: GiftRecord): void;
  /**
   * Every stored correct answer given at `since` or later (answered at: the
   * round's opening plus the answer's latency), oldest first, with the team it
   * was given for and the player's stored (raw) nickname. A row whose team is
   * not a cat id 1–4 is skipped.
   */
  correctAnswersSince(since: number): CorrectAnswer[];
}

export interface StoredCat extends CatProgress {
  name: string;
}

export interface StoredPlayer {
  userId: string;
  nickname: string;
  expTotal: number;
  expWeek: number;
  expWeekKey: string | null;
  firstSeen: number;
  lastSeen: number;
}

export interface StoredRound {
  number: number;
  questionId: string;
  openedAt: number;
  closedAt: number | null;
  winnerCatId: CatId | null;
  /** Null until a checkpoint or End stores the round. */
  teamScores: Record<CatId, number> | null;
  discarded: boolean;
  answers: AnswerRecord[];
}

export interface StoredSession {
  id: number;
  startedAt: number;
  endedAt: number | null;
  winnerCatIds: CatId[];
  rounds: StoredRound[];
  memberships: MembershipRecord[];
}

/** The question bank as the question source reads it. */
export interface QuestionBankStore {
  /** Approved questions, ordered by id, with when each was last used. */
  questionUsage(): QuestionUsage[];
}

export interface Store extends GameStore, QuestionBankStore {
  /**
   * Makes `approved` the set of playable questions: upserts each by id and
   * marks every other stored question unapproved (kept for round history).
   */
  syncQuestions(approved: readonly Question[]): void;
  /** Every stored cat, by id. */
  cats(): StoredCat[];
  player(userId: string): StoredPlayer | undefined;
  /** A session with its rounds (by number, answers in arrival order) and memberships (by user id). */
  sessionHistory(sessionId: number): StoredSession | undefined;
  /** Every stored gift, oldest first. */
  gifts(): StoredGift[];
  close(): void;
}

type QuestionRow = typeof schema.questions.$inferSelect;

/** Reads a stored `team_scores` value; a team missing from it scored 0. */
function toTeamScores(stored: Record<string, number>): Record<CatId, number> {
  return byTeam((catId) => stored[String(catId)] ?? 0);
}

function toAnswerRecord(a: typeof schema.answers.$inferSelect): AnswerRecord {
  return {
    userId: a.userId,
    catId: a.catId as CatId,
    text: a.text,
    correct: a.correct,
    points: a.points,
    latencyMs: a.latencyMs,
  };
}

function toRow(question: Question): typeof schema.questions.$inferInsert {
  const { id, topic, kind, prompt, answer } = question;
  return {
    id,
    topic,
    kind,
    prompt,
    answer,
    choices: 'choices' in question ? [...question.choices] : null,
    aliases: 'aliases' in question ? [...question.aliases] : null,
    approved: true,
  };
}

/** Rebuilds a question from its row, validated like a question file entry. */
function fromRow(row: QuestionRow): Question {
  return questionSchema.parse({
    id: row.id,
    topic: row.topic,
    kind: row.kind,
    prompt: row.prompt,
    answer: row.answer,
    ...(row.choices ? { choices: row.choices } : {}),
    ...(row.aliases ? { aliases: row.aliases } : {}),
  });
}

/**
 * Opens the SQLite database at `path` (`:memory:` for tests), creating the
 * file and its folder if needed, and applies pending migrations.
 */
export function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  const { answers, cats, gifts, memberships, players, questions, rounds, sessionWinners, sessions } = schema;
  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  /** Ids of the session's rounds by number. */
  function roundIds(tx: Tx, sessionId: number): Map<number, number> {
    const rows = tx
      .select({ id: rounds.id, number: rounds.number })
      .from(rounds)
      .where(eq(rounds.sessionId, sessionId))
      .all();
    return new Map(rows.map((r) => [r.number, r.id]));
  }

  function writeProgress(tx: Tx, progress: SessionProgress): void {
    const { sessionId } = progress;
    const ids = roundIds(tx, sessionId);
    const idOf = (number: number) => {
      const id = ids.get(number);
      if (id === undefined) throw new Error(`session ${sessionId} has no round ${number}`);
      return id;
    };

    for (const round of progress.rounds) {
      const roundId = idOf(round.number);
      tx.update(rounds)
        .set({
          closedAt: round.closedAt,
          winnerCatId: round.winnerCatId,
          teamScores: round.teamScores,
          discarded: false,
        })
        .where(eq(rounds.id, roundId))
        .run();
      tx.delete(answers).where(eq(answers.roundId, roundId)).run();
      if (round.answers.length > 0) {
        tx.insert(answers)
          .values(round.answers.map((a) => ({ ...a, roundId })))
          .run();
      }
    }
    for (const number of progress.discardedRounds) {
      const roundId = idOf(number);
      tx.update(rounds).set({ discarded: true }).where(eq(rounds.id, roundId)).run();
      tx.delete(answers).where(eq(answers.roundId, roundId)).run();
    }

    for (const m of progress.memberships) {
      tx.insert(memberships)
        .values({ sessionId, ...m })
        .onConflictDoUpdate({
          target: [memberships.sessionId, memberships.userId],
          set: { catId: m.catId, switches: m.switches, joinedAt: m.joinedAt },
        })
        .run();
    }

    for (const p of progress.players) {
      tx.insert(players)
        .values({
          userId: p.userId,
          nickname: p.nickname,
          firstSeen: p.firstSeenAt,
          lastSeen: p.lastSeenAt,
        })
        .onConflictDoUpdate({
          target: players.userId,
          set: {
            nickname: p.nickname,
            lastSeen: sql`max(${players.lastSeen}, ${p.lastSeenAt})`,
          },
        })
        .run();
    }
  }

  /** The session's answers, by round id, in arrival order. */
  function answersByRound(roundRowIds: number[]): Map<number, AnswerRecord[]> {
    const byRound = new Map<number, AnswerRecord[]>();
    if (roundRowIds.length === 0) return byRound;
    const rows = db
      .select()
      .from(answers)
      .where(inArray(answers.roundId, roundRowIds))
      .orderBy(asc(answers.id))
      .all();
    for (const row of rows) {
      const list = byRound.get(row.roundId) ?? [];
      list.push(toAnswerRecord(row));
      byRound.set(row.roundId, list);
    }
    return byRound;
  }

  function sessionMemberships(sessionId: number): MembershipRecord[] {
    return db
      .select()
      .from(memberships)
      .where(eq(memberships.sessionId, sessionId))
      .orderBy(asc(memberships.userId))
      .all()
      .map((m) => ({ userId: m.userId, catId: m.catId as CatId, switches: m.switches, joinedAt: m.joinedAt }));
  }

  function writeEnding(tx: Tx, sessionId: number, ending: SessionEnding): void {
    tx.update(sessions).set({ endedAt: ending.endedAt }).where(eq(sessions.id, sessionId)).run();
    tx.delete(sessionWinners).where(eq(sessionWinners.sessionId, sessionId)).run();
    if (ending.winnerCatIds.length > 0) {
      tx.insert(sessionWinners)
        .values(ending.winnerCatIds.map((catId) => ({ sessionId, catId })))
        .run();
    }

    for (const cat of ending.cats) {
      tx.update(cats).set({ exp: cat.exp, level: cat.level }).where(eq(cats.id, cat.id)).run();
    }

    for (const { userId, gain } of ending.playerExp) {
      const row = tx.select().from(players).where(eq(players.userId, userId)).get();
      if (!row) throw new Error(`player ${userId} gained EXP without being recorded`);
      // A player without a week yet ('' sorts before every week) starts one with this session.
      const current = { total: row.expTotal, week: row.expWeek, weekKey: row.expWeekKey ?? '' };
      const next = addPlayerExp(current, gain, ending.weekKey);
      tx.update(players)
        .set({ expTotal: next.total, expWeek: next.week, expWeekKey: next.weekKey })
        .where(eq(players.userId, userId))
        .run();
    }
  }

  return {
    loadCats(wanted) {
      return db.transaction((tx) => {
        for (const { id, name } of wanted) {
          tx.insert(cats).values({ id, name }).onConflictDoNothing().run();
        }
        const rows = tx
          .select()
          .from(cats)
          .where(
            inArray(
              cats.id,
              wanted.map((c) => c.id),
            ),
          )
          .orderBy(asc(cats.id))
          .all();
        return rows.map((r) => ({ id: r.id as CatId, exp: r.exp, level: r.level }));
      });
    },

    startSession(startedAt) {
      const row = db.insert(sessions).values({ startedAt }).returning({ id: sessions.id }).get();
      return row.id;
    },

    recordRound(round) {
      db.transaction((tx) => {
        tx.insert(rounds).values(round).run();
        tx.update(questions)
          .set({ timesUsed: sql`${questions.timesUsed} + 1`, lastUsedAt: round.openedAt })
          .where(eq(questions.id, round.questionId))
          .run();
      });
    },

    saveSession(progress, ending) {
      db.transaction((tx) => {
        writeProgress(tx, progress);
        if (ending) writeEnding(tx, progress.sessionId, ending);
      });
    },

    unfinishedSession() {
      const session = db
        .select()
        .from(sessions)
        .where(isNull(sessions.endedAt))
        .orderBy(desc(sessions.id))
        .get();
      if (!session) return undefined;
      const roundRows = db
        .select()
        .from(rounds)
        .where(and(eq(rounds.sessionId, session.id), eq(rounds.discarded, false)))
        .orderBy(asc(rounds.number))
        .all();
      // A checkpoint stores a round with its close time; a round still without one was lost.
      const stored = roundRows.filter((r) => r.closedAt !== null);
      const answersOf = answersByRound(stored.map((r) => r.id));
      const membershipRecords = sessionMemberships(session.id);
      const userIds = [...new Set(membershipRecords.map((m) => m.userId))];
      const nicknames = new Map(
        (userIds.length
          ? db
              .select({ userId: players.userId, nickname: players.nickname })
              .from(players)
              .where(inArray(players.userId, userIds))
              .all()
          : []
        ).map((p) => [p.userId, p.nickname]),
      );
      return {
        sessionId: session.id,
        startedAt: session.startedAt,
        rounds: stored.map((r) => ({
          number: r.number,
          closedAt: r.closedAt ?? 0,
          winnerCatId: r.winnerCatId as CatId | null,
          teamScores: toTeamScores(r.teamScores ?? {}),
          answers: answersOf.get(r.id) ?? [],
        })),
        lostRounds: roundRows.filter((r) => r.closedAt === null).map((r) => r.number),
        memberships: membershipRecords,
        nicknames,
      };
    },

    dropRounds(sessionId, numbers) {
      if (numbers.length === 0) return;
      db.transaction((tx) => {
        const ids = tx
          .select({ id: rounds.id })
          .from(rounds)
          .where(and(eq(rounds.sessionId, sessionId), inArray(rounds.number, [...numbers])))
          .all()
          .map((r) => r.id);
        if (ids.length === 0) return;
        tx.delete(answers).where(inArray(answers.roundId, ids)).run();
        tx.delete(rounds).where(inArray(rounds.id, ids)).run();
      });
    },

    recordGift(gift) {
      db.insert(gifts).values(gift).run();
    },

    correctAnswersSince(since) {
      const answeredAt = sql<number>`${rounds.openedAt} + ${answers.latencyMs}`;
      return db
        .select({ userId: answers.userId, nickname: players.nickname, catId: answers.catId, answeredAt })
        .from(answers)
        .innerJoin(rounds, eq(rounds.id, answers.roundId))
        .innerJoin(players, eq(players.userId, answers.userId))
        .where(and(eq(answers.correct, true), eq(rounds.discarded, false), gte(answeredAt, since)))
        .orderBy(asc(answeredAt), asc(answers.id))
        .all()
        .flatMap(({ catId, ...a }) => (isCatId(catId) ? [{ ...a, catId }] : []));
    },

    questionUsage() {
      return db
        .select()
        .from(questions)
        .where(eq(questions.approved, true))
        .orderBy(asc(questions.id))
        .all()
        .map((row) => ({ question: fromRow(row), lastUsedAt: row.lastUsedAt }));
    },

    syncQuestions(approved) {
      db.transaction((tx) => {
        for (const question of approved) {
          const { id: _id, ...update } = toRow(question);
          tx.insert(questions)
            .values(toRow(question))
            .onConflictDoUpdate({ target: questions.id, set: update })
            .run();
        }
        tx.update(questions)
          .set({ approved: false })
          .where(
            notInArray(
              questions.id,
              approved.map((q) => q.id),
            ),
          )
          .run();
      });
    },

    cats() {
      return db
        .select({ id: cats.id, name: cats.name, exp: cats.exp, level: cats.level })
        .from(cats)
        .orderBy(asc(cats.id))
        .all()
        .map((r) => ({ ...r, id: r.id as CatId }));
    },

    player(userId) {
      return db
        .select({
          userId: players.userId,
          nickname: players.nickname,
          expTotal: players.expTotal,
          expWeek: players.expWeek,
          expWeekKey: players.expWeekKey,
          firstSeen: players.firstSeen,
          lastSeen: players.lastSeen,
        })
        .from(players)
        .where(eq(players.userId, userId))
        .get();
    },

    sessionHistory(sessionId) {
      const session = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
      if (!session) return undefined;
      const winners = db
        .select({ catId: sessionWinners.catId })
        .from(sessionWinners)
        .where(eq(sessionWinners.sessionId, sessionId))
        .orderBy(asc(sessionWinners.catId))
        .all();
      const roundRows = db
        .select()
        .from(rounds)
        .where(eq(rounds.sessionId, sessionId))
        .orderBy(asc(rounds.number))
        .all();
      const answersOf = answersByRound(roundRows.map((r) => r.id));

      return {
        id: session.id,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        winnerCatIds: winners.map((w) => w.catId as CatId),
        rounds: roundRows.map((r) => ({
          number: r.number,
          questionId: r.questionId,
          openedAt: r.openedAt,
          closedAt: r.closedAt,
          winnerCatId: r.winnerCatId as CatId | null,
          teamScores: r.teamScores ? toTeamScores(r.teamScores) : null,
          discarded: r.discarded,
          answers: answersOf.get(r.id) ?? [],
        })),
        memberships: sessionMemberships(sessionId),
      };
    },

    gifts() {
      return db
        .select()
        .from(gifts)
        .orderBy(asc(gifts.id))
        .all()
        .map((g) => ({ ...g, catId: g.catId as CatId | null }));
    },

    close() {
      sqlite.close();
    },
  };
}

/** Resolves `DB_PATH` (relative paths are taken from the repo root). */
export function resolveDbPath(dbPath: string, rootDir: string): string {
  return dbPath === ':memory:' ? dbPath : resolve(rootDir, dbPath);
}
