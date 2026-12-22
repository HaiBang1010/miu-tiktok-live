import { describe, expect, it } from 'vitest';
import { pickQuestion, type QuestionUsage } from '../src/questions/index.js';
import type { Question } from '../src/questions/index.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

function question(id: string, topic: string): Question {
  return {
    id,
    topic,
    kind: 'multipleChoice',
    prompt: `${id}?`,
    choices: ['a', 'b', 'c', 'd'],
    answer: 'A',
  };
}

const usage = (id: string, topic: string, lastUsedAt: number | null = null): QuestionUsage => ({
  question: question(id, topic),
  lastUsedAt,
});

/** Random source that always returns `value`, so the pick is the pool entry at that position. */
const fixed = (value: number) => () => value;

function pick(
  bank: QuestionUsage[],
  options: { previousTopic?: string | null; random?: () => number } = {},
) {
  return pickQuestion(bank, {
    now: NOW,
    repeatWindowDays: 7,
    previousTopic: options.previousTopic ?? null,
    random: options.random ?? fixed(0),
  });
}

describe('pickQuestion', () => {
  it('picks among unused questions with the random source', () => {
    const bank = [usage('q1', 'a'), usage('q2', 'b'), usage('q3', 'c')];
    expect(pick(bank, { random: fixed(0) })?.question.id).toBe('q1');
    expect(pick(bank, { random: fixed(0.5) })?.question.id).toBe('q2');
    expect(pick(bank, { random: fixed(0.999) })?.question.id).toBe('q3');
  });

  it('skips questions used within the repeat window', () => {
    const bank = [
      usage('recent', 'a', NOW - 6 * DAY),
      usage('old', 'a', NOW - 8 * DAY),
      usage('never', 'a', null),
    ];
    const ids = [0, 0.5, 0.999].map((r) => pick(bank, { random: fixed(r) })?.question.id);
    expect(ids).toEqual(['old', 'never', 'never']);
    expect(pick(bank)?.reused).toBe(false);
  });

  it('treats a question used exactly at the window edge as unused again', () => {
    const bank = [usage('edge', 'a', NOW - 7 * DAY), usage('recent', 'a', NOW - 1)];
    expect(pick(bank)).toMatchObject({ question: { id: 'edge' }, reused: false });
  });

  it("avoids the previous round's topic when another topic is available", () => {
    const bank = [usage('a1', 'animals', null), usage('a2', 'animals', null), usage('g1', 'general', null)];
    for (const r of [0, 0.5, 0.999]) {
      expect(pick(bank, { previousTopic: 'animals', random: fixed(r) })?.question.id).toBe('g1');
    }
  });

  it('repeats the topic when only that topic has unused questions', () => {
    const bank = [usage('a1', 'animals', null), usage('g1', 'general', NOW - DAY)];
    expect(pick(bank, { previousTopic: 'animals' })).toMatchObject({
      question: { id: 'a1' },
      reused: false,
    });
  });

  it('falls back to the least recently used question when every question is in the window', () => {
    const bank = [
      usage('q1', 'a', NOW - 2 * DAY),
      usage('q2', 'b', NOW - 5 * DAY),
      usage('q3', 'c', NOW - 1 * DAY),
    ];
    expect(pick(bank, { random: fixed(0.999) })).toMatchObject({
      question: { id: 'q2' },
      reused: true,
    });
  });

  it('allows repeats right away with a zero-day window', () => {
    const bank = [usage('q1', 'a', NOW - 1)];
    expect(
      pickQuestion(bank, { now: NOW, repeatWindowDays: 0, previousTopic: null, random: fixed(0) }),
    ).toMatchObject({ question: { id: 'q1' }, reused: false });
  });

  it('returns null for an empty bank', () => {
    expect(pick([])).toBeNull();
  });
});
