import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../src/config.js';
import { loadQuestionFiles, parseQuestionFile } from '../src/questions/index.js';

const valid = {
  id: 'q1',
  topic: 'animals',
  kind: 'multipleChoice',
  prompt: 'Prompt?',
  choices: ['a', 'b', 'c', 'd'],
  answer: 'C',
};

describe('question files', () => {
  it('ships a sample bank of at least 15 questions across 3 topics, mixing both kinds', () => {
    const questions = loadQuestionFiles(join(ROOT_DIR, 'assets/questions'));
    expect(questions.length).toBeGreaterThanOrEqual(15);
    expect(new Set(questions.map((q) => q.topic)).size).toBeGreaterThanOrEqual(3);
    expect(questions.some((q) => q.kind === 'multipleChoice')).toBe(true);
    expect(questions.some((q) => q.kind === 'fillIn')).toBe(true);
  });

  it('accepts a fill-in question with aliases', () => {
    const fillIn = {
      id: 'f1',
      topic: 'animals',
      kind: 'fillIn',
      prompt: 'Prompt?',
      answer: 'meo',
      aliases: ['miu'],
    };
    expect(parseQuestionFile({ questions: [fillIn] }, 'x.json')).toEqual([fillIn]);
  });

  it('accepts a well-formed multiple-choice question', () => {
    expect(parseQuestionFile({ questions: [valid] }, 'x.json')).toEqual([valid]);
  });

  it.each([
    ['three choices', { ...valid, choices: ['a', 'b', 'c'] }],
    ['an answer outside A–D', { ...valid, answer: 'E' }],
    ['a lowercase answer', { ...valid, answer: 'c' }],
    ['an empty prompt', { ...valid, prompt: '' }],
  ])('rejects %s, naming the file', (_name, question) => {
    expect(() => parseQuestionFile({ questions: [question] }, 'bad.json')).toThrow(/bad\.json/);
  });

  it('rejects a file without questions', () => {
    expect(() => parseQuestionFile({ questions: [] }, 'empty.json')).toThrow(/empty\.json/);
  });
});
