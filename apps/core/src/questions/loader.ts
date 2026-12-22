import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { questionSchema, type Question } from './types.js';

const questionFileSchema = z.object({ questions: z.array(questionSchema).min(1) });

/** Limits that keep a question readable on the stage (from `config/game.json`). */
export interface QuestionLimits {
  /** Longest prompt, in characters as shown on screen. */
  maxPromptLength: number;
}

/** On-screen characters: a Vietnamese letter with its diacritics counts once. */
function displayLength(text: string): number {
  return [...text.normalize('NFC')].length;
}

/** Validates one approved question file; throws a readable error naming the source. */
export function parseQuestionFile(
  input: unknown,
  source: string,
  limits: QuestionLimits,
): Question[] {
  const parsed = questionFileSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid question file ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  const tooLong = parsed.data.questions
    .filter(({ prompt }) => displayLength(prompt) > limits.maxPromptLength)
    .map(
      ({ id, prompt }) =>
        `question "${id}": prompt is ${displayLength(prompt)} characters, longer than the ${limits.maxPromptLength} that fit on the stage`,
    );
  if (tooLong.length > 0) {
    throw new Error(`Invalid question file ${source}:\n${tooLong.join('\n')}`);
  }
  return parsed.data.questions;
}

/** Loads and validates every `*.json` question file in `dir`. Question ids must be unique. */
export function loadQuestionFiles(dir: string, limits: QuestionLimits): Question[] {
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
  const questions: Question[] = [];
  for (const name of files) {
    const path = join(dir, name);
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      throw new Error(`Invalid question file ${path}: ${(error as Error).message}`, {
        cause: error,
      });
    }
    questions.push(...parseQuestionFile(json, path, limits));
  }

  const seen = new Set<string>();
  for (const { id } of questions) {
    if (seen.has(id)) throw new Error(`Duplicate question id "${id}" in ${dir}`);
    seen.add(id);
  }
  if (questions.length === 0) throw new Error(`No question files found in ${dir}`);
  return questions;
}
