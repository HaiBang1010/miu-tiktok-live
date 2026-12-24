import { describe, expect, it } from 'vitest';
import { headKeepers, type CorrectAnswer } from '../src/game/head-keepers.js';

// Monday 21 December 2026, 00:00 in UTC+7 is Sunday 20 December, 17:00 UTC.
const MONDAY = Date.UTC(2026, 11, 20, 17);
const MINUTE = 60_000;
/** Tuesday of the same week, 10:00 in UTC+7. */
const NOW = MONDAY + 34 * 60 * MINUTE;

function correct(userId: string, catId: CorrectAnswer['catId'], answeredAt: number, nickname = userId): CorrectAnswer {
  return { userId, nickname, catId, answeredAt };
}

describe('headKeepers', () => {
  it('names, per cat, the player with the most correct answers for that team', () => {
    const answers = [
      correct('lan', 1, MONDAY + 1 * MINUTE, 'Lan'),
      correct('minh', 1, MONDAY + 2 * MINUTE, 'Minh'),
      correct('lan', 1, MONDAY + 3 * MINUTE, 'Lan'),
      correct('hoa', 3, MONDAY + 4 * MINUTE, 'Hoa'),
    ];
    expect(headKeepers(answers, NOW, 7)).toEqual({
      1: { userId: 'lan', nickname: 'Lan', correctAnswers: 2 },
      2: null,
      3: { userId: 'hoa', nickname: 'Hoa', correctAnswers: 1 },
      4: null,
    });
  });

  it('breaks a tie in favour of whoever reached that count first', () => {
    const answers = [
      correct('minh', 2, MONDAY + 1 * MINUTE),
      correct('lan', 2, MONDAY + 2 * MINUTE),
      // Lan reaches 2 at minute 3, Minh only at minute 5.
      correct('lan', 2, MONDAY + 3 * MINUTE),
      correct('minh', 2, MONDAY + 5 * MINUTE),
    ];
    expect(headKeepers(answers, NOW, 7)[2]).toEqual({ userId: 'lan', nickname: 'lan', correctAnswers: 2 });
  });

  it('decides the tie by time even when the answers arrive out of order', () => {
    const answers = [
      correct('minh', 2, MONDAY + 5 * MINUTE),
      correct('lan', 2, MONDAY + 3 * MINUTE),
    ];
    expect(headKeepers(answers, NOW, 7)[2]?.userId).toBe('lan');
  });

  it("counts a player's correct answers only for the team they answered for", () => {
    const answers = [
      correct('lan', 1, MONDAY + 1 * MINUTE),
      correct('lan', 1, MONDAY + 2 * MINUTE),
      // Lan switched to team 2: these two count for cat 2 only.
      correct('lan', 2, MONDAY + 3 * MINUTE),
      correct('lan', 2, MONDAY + 4 * MINUTE),
      correct('minh', 1, MONDAY + 5 * MINUTE),
      correct('minh', 1, MONDAY + 6 * MINUTE),
      correct('minh', 1, MONDAY + 7 * MINUTE),
    ];
    const keepers = headKeepers(answers, NOW, 7);
    expect(keepers[1]).toEqual({ userId: 'minh', nickname: 'minh', correctAnswers: 3 });
    expect(keepers[2]).toEqual({ userId: 'lan', nickname: 'lan', correctAnswers: 2 });
  });

  it('gives every cat null when nobody answered correctly', () => {
    expect(headKeepers([], NOW, 7)).toEqual({ 1: null, 2: null, 3: null, 4: null });
  });

  it('counts only the week of `now`, starting Monday 00:00 at the configured offset', () => {
    const answers = [
      // Sunday 23:59 UTC+7: last week.
      correct('minh', 4, MONDAY - MINUTE),
      correct('minh', 4, MONDAY - 2 * MINUTE),
      // Monday 00:00 UTC+7: this week.
      correct('lan', 4, MONDAY),
    ];
    expect(headKeepers(answers, NOW, 7)[4]).toEqual({ userId: 'lan', nickname: 'lan', correctAnswers: 1 });
    // In UTC the week starts 7 hours later, so all three fall in the week before Monday 00:00 UTC.
    expect(headKeepers(answers, MONDAY + 3 * 60 * MINUTE, 0)[4]?.userId).toBe('minh');
  });
});
