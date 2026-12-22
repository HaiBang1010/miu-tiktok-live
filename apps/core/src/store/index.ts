import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { asc, eq, notInArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { questionSchema, type Question } from '../questions/types.js';
import type { QuestionUsage } from '../questions/picking.js';
import * as schema from './schema.js';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../drizzle');

export interface RoundRecord {
  sessionId: number;
  /** 1-based round number within the session. */
  number: number;
  questionId: string;
  openedAt: number;
}

/**
 * What GameEngine needs from persistence. Kept narrow so the engine never
 * sees SQL; later milestones add progression and checkpoints here.
 */
export interface GameStore {
  /** Records a new session and returns its id. */
  startSession(startedAt: number): number;
  /** Records an opened round; its question counts as used from `openedAt`. */
  recordRound(round: RoundRecord): void;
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
  close(): void;
}

type QuestionRow = typeof schema.questions.$inferSelect;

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

  const { questions, rounds, sessions } = schema;

  return {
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

    close() {
      sqlite.close();
    },
  };
}

/** Resolves `DB_PATH` (relative paths are taken from the repo root). */
export function resolveDbPath(dbPath: string, rootDir: string): string {
  return dbPath === ':memory:' ? dbPath : resolve(rootDir, dbPath);
}
