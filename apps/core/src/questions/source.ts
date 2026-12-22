import type { Clock } from '../clock.js';
import type { Random } from '../random.js';
import type { QuestionBankStore } from '../store/index.js';
import { pickQuestion, type QuestionPick } from './picking.js';

/**
 * Where GameEngine gets the question for each new round. The engine records
 * the round it opens, which marks the question as used.
 */
export interface QuestionSource {
  /** The question for the next round. Never fails while the bank has an approved question. */
  next(): QuestionPick;
}

export interface QuestionBankOptions {
  store: QuestionBankStore;
  clock: Pick<Clock, 'now'>;
  random: Random;
  repeatWindowDays: number;
}

/** Picks from the approved questions in the store; see `pickQuestion` for the rules. */
export function createQuestionBank(options: QuestionBankOptions): QuestionSource {
  return {
    next() {
      const bank = options.store.questionUsage();
      // The previous round's question is the most recently used one.
      let previous: (typeof bank)[number] | undefined;
      for (const usage of bank) {
        if (usage.lastUsedAt !== null && (previous?.lastUsedAt ?? -Infinity) < usage.lastUsedAt) {
          previous = usage;
        }
      }
      const pick = pickQuestion(bank, {
        now: options.clock.now(),
        repeatWindowDays: options.repeatWindowDays,
        previousTopic: previous?.question.topic ?? null,
        random: options.random,
      });
      if (!pick) throw new Error('The question bank has no approved question');
      return pick;
    },
  };
}
