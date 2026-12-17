import { describe, expect, it } from 'vitest';
import { countMembers, joinTeam, parseTeamCommand, smallestTeam } from '../src/game/teams.js';

describe('parseTeamCommand', () => {
  it('accepts a single digit 1-4, ignoring surrounding spaces', () => {
    expect(parseTeamCommand('1')).toBe(1);
    expect(parseTeamCommand(' 4 ')).toBe(4);
  });

  it('rejects anything else', () => {
    for (const text of ['0', '5', '12', '1a', 'A', '', 'team 1', '１']) {
      expect(parseTeamCommand(text)).toBeNull();
    }
  });
});

describe('joinTeam', () => {
  it('joins a player without a team', () => {
    expect(joinTeam(undefined, 2, 1)).toEqual({
      kind: 'joined',
      membership: { catId: 2, switches: 0 },
    });
  });

  it('does nothing when the player picks their current team', () => {
    expect(joinTeam({ catId: 2, switches: 0 }, 2, 1)).toEqual({ kind: 'unchanged' });
  });

  it('allows switching up to the limit', () => {
    expect(joinTeam({ catId: 2, switches: 0 }, 3, 1)).toEqual({
      kind: 'switched',
      membership: { catId: 3, switches: 1 },
    });
  });

  it('rejects switching past the limit', () => {
    expect(joinTeam({ catId: 3, switches: 1 }, 1, 1)).toEqual({
      kind: 'rejected',
      reason: 'switch-limit',
    });
  });

  it('rejects every switch when the limit is 0', () => {
    expect(joinTeam({ catId: 1, switches: 0 }, 2, 0).kind).toBe('rejected');
  });
});

describe('countMembers / smallestTeam', () => {
  it('counts members per team', () => {
    const counts = countMembers([
      { catId: 1, switches: 0 },
      { catId: 1, switches: 1 },
      { catId: 4, switches: 0 },
    ]);
    expect(counts).toEqual({ 1: 2, 2: 0, 3: 0, 4: 1 });
  });

  it('picks the smallest team, lowest id on ties', () => {
    expect(smallestTeam({ 1: 3, 2: 1, 3: 1, 4: 2 })).toBe(2);
    expect(smallestTeam({ 1: 0, 2: 0, 3: 0, 4: 0 })).toBe(1);
  });
});
