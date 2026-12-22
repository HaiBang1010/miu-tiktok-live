import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readGameConfig, ROOT_DIR } from '../src/config.js';
import { loadQuestionFiles, parseQuestionFile } from '../src/questions/index.js';

const limits = { maxPromptLength: 90 };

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
    const questions = loadQuestionFiles(join(ROOT_DIR, 'assets/questions'), readGameConfig().questions);
    expect(questions.length).toBeGreaterThanOrEqual(15);
    expect(new Set(questions.map((q) => q.topic)).size).toBeGreaterThanOrEqual(3);
    expect(questions.filter((q) => q.kind === 'multipleChoice').length).toBeGreaterThanOrEqual(5);
    expect(questions.filter((q) => q.kind === 'fillIn').length).toBeGreaterThanOrEqual(3);
  });

  it('accepts a well-formed multiple-choice question', () => {
    expect(parseQuestionFile({ questions: [valid] }, 'x.json', limits)).toEqual([valid]);
  });

  it.each([
    ['three choices', { ...valid, choices: ['a', 'b', 'c'] }],
    ['an answer outside A–D', { ...valid, answer: 'E' }],
    ['a lowercase answer', { ...valid, answer: 'c' }],
    ['an empty prompt', { ...valid, prompt: '' }],
  ])('rejects %s, naming the file', (_name, question) => {
    expect(() => parseQuestionFile({ questions: [question] }, 'bad.json', limits)).toThrow(/bad\.json/);
  });

  it('rejects a file without questions', () => {
    expect(() => parseQuestionFile({ questions: [] }, 'empty.json', limits)).toThrow(/empty\.json/);
  });
});

describe('fill-in question files', () => {
  const fillIn = {
    id: 'f1',
    topic: 'vietnam',
    kind: 'fillIn',
    prompt: 'Capital?',
    answer: 'Hà Nội',
    aliases: ['HN'],
  };

  it('accepts a fill-in question with an answer and aliases', () => {
    expect(parseQuestionFile({ questions: [fillIn] }, 'x.json', limits)).toEqual([fillIn]);
  });

  it('defaults aliases to none', () => {
    const { aliases: _aliases, ...withoutAliases } = fillIn;
    expect(parseQuestionFile({ questions: [withoutAliases] }, 'x.json', limits)).toEqual([
      { ...withoutAliases, aliases: [] },
    ]);
  });

  it.each([
    ['a number answer', { ...fillIn, answer: '1945' }],
    ['a number answer with spaces', { ...fillIn, answer: ' 3 ' }],
    ['a number alias', { ...fillIn, aliases: ['HN', '2'] }],
    ['an answer with nothing left after normalisation', { ...fillIn, answer: '😂!' }],
  ])('rejects %s, naming the file', (_name, question) => {
    expect(() => parseQuestionFile({ questions: [question] }, 'bad.json', limits)).toThrow(/bad\.json/);
  });
});


describe('question prompt length', () => {
  const fillIn = { id: 'f1', topic: 'vietnam', kind: 'fillIn', prompt: '?', answer: 'Hà Nội' };

  it('accepts a prompt of exactly the limit', () => {
    const question = { ...valid, prompt: 'a'.repeat(90) };
    expect(parseQuestionFile({ questions: [question] }, 'x.json', limits)).toEqual([question]);
  });

  it.each([
    ['multiple-choice', { ...valid, id: 'too-long-mc', prompt: 'a'.repeat(91) }],
    ['fill-in', { ...fillIn, id: 'too-long-fill', prompt: 'a'.repeat(91) }],
  ])('rejects a %s prompt one character over the limit, naming the question id and file', (_kind, question) => {
    expect(() => parseQuestionFile({ questions: [valid, question] }, 'long.json', limits)).toThrow(
      new RegExp(`long\\.json[\\s\\S]*"${question.id}"[\\s\\S]*91[\\s\\S]*90`),
    );
  });

  it('counts a Vietnamese letter with its diacritics as one character', () => {
    // "ộ" typed as o + combining circumflex + combining dot below: one letter on screen.
    const decomposed = 'Hà Nội'.normalize('NFD');
    const prompt = decomposed.repeat(15);
    expect(prompt.length).toBeGreaterThan(90);
    const question = { ...valid, prompt };
    expect(parseQuestionFile({ questions: [question] }, 'x.json', limits)).toHaveLength(1);
  });
});
