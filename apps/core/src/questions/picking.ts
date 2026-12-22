import type { Random } from '../random.js';
import type { Question } from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** An approved question and when a round last used it (epoch ms; null if never). */
export interface QuestionUsage {
  question: Question;
  lastUsedAt: number | null;
}

export interface PickOptions {
  now: number;
  /** A question used less than this many days ago is not picked while others remain. */
  repeatWindowDays: number;
  /** Topic of the previous round; avoided when another topic has an unused question. */
  previousTopic: string | null;
  random: Random;
}

export interface QuestionPick {
  question: Question;
  /** True when every question was used within the repeat window and this is the least recently used one. */
  reused: boolean;
}

/**
 * Picks the next round's question: random among questions unused in the repeat
 * window, preferring a topic other than the previous round's; when none is
 * unused, the least recently used question. Null only for an empty bank.
 */
export function pickQuestion(bank: readonly QuestionUsage[], options: PickOptions): QuestionPick | null {
  const windowStart = options.now - options.repeatWindowDays * DAY_MS;
  const unused = bank.filter((u) => u.lastUsedAt === null || u.lastUsedAt <= windowStart);

  if (unused.length > 0) {
    const otherTopic = unused.filter((u) => u.question.topic !== options.previousTopic);
    const pool = otherTopic.length > 0 ? otherTopic : unused;
    const index = Math.min(Math.floor(options.random() * pool.length), pool.length - 1);
    return { question: (pool[index] as QuestionUsage).question, reused: false };
  }

  let oldest: QuestionUsage | undefined;
  for (const u of bank) {
    if (!oldest || (u.lastUsedAt ?? 0) < (oldest.lastUsedAt ?? 0)) oldest = u;
  }
  return oldest ? { question: oldest.question, reused: true } : null;
}
