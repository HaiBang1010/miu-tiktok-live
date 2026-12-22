import { describe, expect, it } from 'vitest';
import { addPlayerExp, catExpGains, levelForExp, levelStartExp, weekKey } from '../src/game/progression.js';

describe('catExpGains', () => {
  it('grows each cat by its team session score, plus the bonus for the session winner', () => {
    expect(catExpGains({ 1: 100, 2: 40, 3: 0, 4: 12.5 }, [1], 0.2)).toEqual({
      1: 120,
      2: 40,
      3: 0,
      4: 13,
    });
  });

  it('gives every shared session winner the bonus', () => {
    expect(catExpGains({ 1: 28, 2: 28, 3: 5, 4: 0 }, [1, 2], 0.2)).toEqual({
      1: 34,
      2: 34,
      3: 5,
      4: 0,
    });
  });

  it('gives no bonus when there is no session winner', () => {
    expect(catExpGains({ 1: 0, 2: 0, 3: 0, 4: 0 }, [], 0.2)).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0 });
  });

  it('rounds the gain to whole EXP', () => {
    // 11.67 × 1.2 = 14.004; 8.45 stays 8.45 → 8.
    expect(catExpGains({ 1: 11.67, 2: 8.45, 3: 0, 4: 0 }, [1], 0.2)).toEqual({
      1: 14,
      2: 8,
      3: 0,
      4: 0,
    });
  });
});

describe('levelForExp', () => {
  // Design doc: level n needs 500 × n^1.5 EXP (level 2 ≈ 1,414, level 5 ≈ 5,590).
  const rules = { levelBase: 500, levelExponent: 1.5 };

  it.each([
    [0, 1],
    [1414, 1],
    [1415, 2],
    [2597, 2],
    [2598, 2],
    [2599, 3],
    [4000, 4],
    [5590, 4],
    [5591, 5],
    [100_000, 34],
  ])('%i EXP → level %i', (exp, level) => {
    expect(levelForExp(exp, rules)).toBe(level);
  });

  it('reaches a level exactly at its threshold', () => {
    // 4 × 2^2 = 16 EXP for level 2, 4 × 3^2 = 36 for level 3.
    const square = { levelBase: 4, levelExponent: 2 };
    expect([15, 16, 35, 36].map((exp) => levelForExp(exp, square))).toEqual([1, 2, 2, 3]);
  });
});

describe('levelStartExp', () => {
  const rules = { levelBase: 500, levelExponent: 1.5 };

  it.each([
    [1, 0],
    [2, 1415],
    [3, 2599],
    [4, 4000],
    [5, 5591],
  ])('level %i starts at %i whole EXP', (level, exp) => {
    expect(levelStartExp(level, rules)).toBe(exp);
  });

  it('is the first EXP at which levelForExp gives the level', () => {
    for (const level of [2, 3, 4, 5, 10, 34]) {
      const start = levelStartExp(level, rules);
      expect([levelForExp(start - 1, rules), levelForExp(start, rules)]).toEqual([level - 1, level]);
    }
  });
});

describe('weekKey', () => {
  // Monday 21 December 2026, 00:00 in UTC+7 is Sunday 20 December, 17:00 UTC.
  const mondayMidnight = Date.UTC(2026, 11, 20, 17);

  it.each([
    ['one ms before Monday 00:00 UTC+7', mondayMidnight - 1, '2026-12-14'],
    ['Monday 00:00 UTC+7', mondayMidnight, '2026-12-21'],
    ['Sunday 23:59 UTC+7 at the end of the week', mondayMidnight + 7 * 86_400_000 - 60_000, '2026-12-21'],
    ['Monday 09:00 UTC, still Monday in UTC+7', Date.UTC(2026, 11, 21, 9), '2026-12-21'],
  ])('%s', (_label, ms, key) => {
    expect(weekKey(ms, 7)).toBe(key);
  });

  it('follows the configured offset, not the machine time zone', () => {
    expect(weekKey(mondayMidnight, 0)).toBe('2026-12-14');
    expect(weekKey(Date.UTC(2026, 11, 21, 0), 0)).toBe('2026-12-21');
  });

  it('keys a session that spans Monday midnight by its start', () => {
    const startedAt = mondayMidnight - 30 * 60_000;
    const endedAt = mondayMidnight + 30 * 60_000;
    expect(weekKey(startedAt, 7)).toBe('2026-12-14');
    expect(weekKey(endedAt, 7)).toBe('2026-12-21');
  });
});

describe('addPlayerExp', () => {
  it('adds the session points to lifetime and weekly EXP within the same week', () => {
    expect(addPlayerExp({ total: 100, week: 40, weekKey: '2026-12-21' }, 25, '2026-12-21')).toEqual({
      total: 125,
      week: 65,
      weekKey: '2026-12-21',
    });
  });

  it('starts weekly EXP over in a new week', () => {
    expect(addPlayerExp({ total: 100, week: 40, weekKey: '2026-12-14' }, 25, '2026-12-21')).toEqual({
      total: 125,
      week: 25,
      weekKey: '2026-12-21',
    });
  });

  it('starts a new player from zero', () => {
    expect(addPlayerExp(null, 15, '2026-12-21')).toEqual({ total: 15, week: 15, weekKey: '2026-12-21' });
  });

  it('keeps the current week when a session from an earlier week ends late', () => {
    expect(addPlayerExp({ total: 100, week: 40, weekKey: '2026-12-21' }, 25, '2026-12-14')).toEqual({
      total: 125,
      week: 40,
      weekKey: '2026-12-21',
    });
  });

  it('adds nothing for a session without points', () => {
    expect(addPlayerExp({ total: 7, week: 7, weekKey: '2026-12-21' }, 0, '2026-12-21')).toEqual({
      total: 7,
      week: 7,
      weekKey: '2026-12-21',
    });
  });
});
