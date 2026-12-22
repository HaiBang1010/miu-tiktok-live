import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT_DIR } from '../src/config.js';
import { createSampleQuestionSource, loadQuestionFiles, parseQuestionFile } from '../src/questions/index.js';

const valid = {
  id: 'q1',
  topic: 'animals',
  kind: 'multipleChoice',
  prompt: 'Prompt?',
  choices: ['a', 'b', 'c', 'd'],
  answer: 'C',
};

describe('question files', () => {
  it('ships a valid sample file with at least 5 multiple-choice questions', () => {
    const questions = loadQuestionFiles(join(ROOT_DIR, 'assets/questions'));
    expect(questions.filter((q) => q.kind === 'multipleChoice').length).toBeGreaterThanOrEqual(5);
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

describe('sample question source', () => {
  it('hands out the questions in order, then starts over', () => {
    const questions = parseQuestionFile({ questions: [valid, { ...valid, id: 'q2' }] }, 't.json');
    const source = createSampleQuestionSource(questions);
    expect([source.next(), source.next(), source.next()].map((q) => q.id)).toEqual([
      'q1',
      'q2',
      'q1',
    ]);
  });
});
