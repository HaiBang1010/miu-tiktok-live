import { describe, expect, it } from 'vitest';
import type { CatId } from '@miu/shared';
import { openStore, type AnswerRecord, type Store } from '../src/store/index.js';

const MINUTE = 60_000;
const WEEK_START = Date.UTC(2026, 11, 20, 17); // Monday 21 December 2026, 00:00 in UTC+7

function answer(userId: string, catId: CatId, correct: boolean, latencyMs: number): AnswerRecord {
  return { userId, catId, text: correct ? 'B' : 'A', correct, points: correct ? 10 : 0, latencyMs };
}

/** A store with one question and a session whose rounds open at the given times, each with its answers. */
function storeWithRounds(rounds: { openedAt: number; answers: AnswerRecord[] }[]): Store {
  const store = openStore(':memory:');
  store.syncQuestions([
    { id: 'q1', topic: 'animals', kind: 'multipleChoice', prompt: 'Q?', choices: ['a', 'b', 'c', 'd'], answer: 'B' },
  ]);
  const sessionId = store.startSession(rounds[0]?.openedAt ?? 0);
  rounds.forEach((r, i) => store.recordRound({ sessionId, number: i + 1, questionId: 'q1', openedAt: r.openedAt }));
  const userIds = [...new Set(rounds.flatMap((r) => r.answers.map((a) => a.userId)))];
  store.saveSession({
    sessionId,
    rounds: rounds.map((r, i) => ({
      number: i + 1,
      closedAt: r.openedAt + 20_000,
      winnerCatId: null,
      teamScores: { 1: 0, 2: 0, 3: 0, 4: 0 },
      answers: r.answers,
    })),
    discardedRounds: [],
    memberships: [],
    players: userIds.map((userId) => ({ userId, nickname: `Nick ${userId}`, firstSeenAt: 0, lastSeenAt: 0 })),
  });
  return store;
}

describe('Store correctAnswersSince', () => {
  it('reads correct answers from the given moment on, with the team, the time answered and the nickname', () => {
    const store = storeWithRounds([
      // Opened a minute before the week starts: an answer after 30 s is last week, one after 90 s this week.
      { openedAt: WEEK_START - MINUTE, answers: [answer('u1', 1, true, 30_000), answer('u2', 2, true, 60_000)] },
      { openedAt: WEEK_START + MINUTE, answers: [answer('u1', 3, true, 5_000), answer('u3', 4, false, 6_000)] },
    ]);

    expect(store.correctAnswersSince(WEEK_START)).toEqual([
      { userId: 'u2', nickname: 'Nick u2', catId: 2, answeredAt: WEEK_START },
      { userId: 'u1', nickname: 'Nick u1', catId: 3, answeredAt: WEEK_START + MINUTE + 5_000 },
    ]);
  });

  it('skips a stored answer whose team is not a cat id 1–4', () => {
    const store = storeWithRounds([
      // A row the database could hold but the game never writes: team 7.
      { openedAt: WEEK_START, answers: [answer('u1', 7 as CatId, true, 1_000), answer('u2', 4, true, 2_000)] },
    ]);

    expect(store.correctAnswersSince(WEEK_START)).toEqual([
      { userId: 'u2', nickname: 'Nick u2', catId: 4, answeredAt: WEEK_START + 2_000 },
    ]);
  });
});
