import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { questionSchema, type Question } from './types.js';

const questionFileSchema = z.object({ questions: z.array(questionSchema).min(1) });

/** Validates one approved question file; throws a readable error naming the source. */
export function parseQuestionFile(input: unknown, source: string): Question[] {
  const parsed = questionFileSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Invalid question file ${source}:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data.questions;
}

/** Loads and validates every `*.json` question file in `dir`. Question ids must be unique. */
export function loadQuestionFiles(dir: string): Question[] {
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
    questions.push(...parseQuestionFile(json, path));
  }

  const seen = new Set<string>();
  for (const { id } of questions) {
    if (seen.has(id)) throw new Error(`Duplicate question id "${id}" in ${dir}`);
    seen.add(id);
  }
  if (questions.length === 0) throw new Error(`No question files found in ${dir}`);
  return questions;
}
