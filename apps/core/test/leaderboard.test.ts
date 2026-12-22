import type { PlayerResultView } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { rankInTeam, rankTeams, topPlayers } from '../src/game/leaderboard.js';

describe('rankTeams', () => {
  it('orders teams by session score, then rounds won, then cat id', () => {
    expect(
      rankTeams({ 1: 10, 2: 25.5, 3: 10, 4: 10 }, { 1: 1, 2: 2, 3: 2, 4: 1 }),
    ).toEqual([
      { catId: 2, sessionScore: 25.5, roundsWon: 2 },
      { catId: 3, sessionScore: 10, roundsWon: 2 },
      { catId: 1, sessionScore: 10, roundsWon: 1 },
      { catId: 4, sessionScore: 10, roundsWon: 1 },
    ]);
  });
});

const player = (userId: string, points: number): PlayerResultView => ({
  userId,
  nickname: userId,
  catId: 1,
  points,
});

describe('topPlayers', () => {
  it('keeps the best players by points, earlier players first on a tie', () => {
    const players = [
      player('a', 10),
      player('b', 28),
      player('c', 15),
      player('d', 15),
      player('e', 12),
      player('f', 13),
      player('g', 30),
    ];
    expect(topPlayers(players, 5).map((p) => p.userId)).toEqual(['g', 'b', 'c', 'd', 'f']);
  });

  it('leaves out players without points', () => {
    expect(topPlayers([player('a', 0), player('b', 10)], 5).map((p) => p.userId)).toEqual(['b']);
  });
});

describe('rankInTeam', () => {
  it('is 1 plus the number of teammates with more session points', () => {
    expect(rankInTeam(45, [60, 45, 30, 90])).toBe(3);
  });

  it('gives tied players the same rank', () => {
    expect(rankInTeam(20, [20, 10])).toBe(1);
    expect(rankInTeam(10, [20, 20])).toBe(3);
  });

  it('ranks a player without points after every teammate who scored', () => {
    expect(rankInTeam(0, [15, 0, 0])).toBe(2);
  });
});
