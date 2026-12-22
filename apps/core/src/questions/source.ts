import type { Question } from './types.js';

/**
 * Where GameEngine gets the question for each new round. The SQLite question
 * bank replaces the sample source later; the engine only depends on this.
 */
export interface QuestionSource {
  /** The question for the next round. Never fails: a source always has one. */
  next(): Question;
}

/** Cycles through a fixed list of questions in order. */
export function createSampleQuestionSource(questions: readonly Question[]): QuestionSource {
  if (questions.length === 0) throw new Error('question source needs at least one question');
  let index = 0;
  return {
    next() {
      const question = questions[index % questions.length] as Question;
      index += 1;
      return question;
    },
  };
}
