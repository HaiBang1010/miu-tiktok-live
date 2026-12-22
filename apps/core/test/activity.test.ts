import type { CatId } from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { activeTeamMembers } from '../src/game/activity.js';

const WINDOW = 180_000;
const NOW = 1_000_000;

function count(
  members: [string, CatId][],
  lastCommentAt: [string, number][],
  scorers: { userId: string; catId: CatId }[] = [],
) {
  return activeTeamMembers({
    members,
    lastCommentAt: new Map(lastCommentAt),
    scorers,
    now: NOW,
    windowMs: WINDOW,
  });
}

describe('activeTeamMembers', () => {
  it('counts team members who commented within the window', () => {
    expect(
      count(
        [
          ['a', 1],
          ['b', 1],
          ['c', 2],
          ['d', 3],
        ],
        [
          ['a', NOW - 1_000],
          ['b', NOW - WINDOW], // exactly at the edge still counts
          ['c', NOW - WINDOW - 1], // just outside
        ],
      ),
    ).toEqual({ 1: 2, 2: 0, 3: 0, 4: 0 });
  });

  it('ignores comments from viewers without a team', () => {
    expect(count([['a', 1]], [['stranger', NOW]])).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0 });
  });

  it('counts the team a member belongs to now', () => {
    expect(count([['a', 4]], [['a', NOW]])).toEqual({ 1: 0, 2: 0, 3: 0, 4: 1 });
  });

  it('counts a player who answered correctly as active for the team they answered for', () => {
    expect(
      count(
        [
          ['a', 1],
          ['b', 2],
        ],
        [],
        [
          { userId: 'a', catId: 1 },
          { userId: 'b', catId: 1 }, // switched to team 2 after answering
        ],
      ),
    ).toEqual({ 1: 2, 2: 0, 3: 0, 4: 0 });
  });

  it('counts a correct answerer who then switched teams only for the team they answered for', () => {
    // 'b' answered correctly for team 1, then typed `2` (a recent comment) to switch.
    expect(
      count(
        [
          ['a', 2],
          ['b', 2],
        ],
        [
          ['a', NOW - 1_000],
          ['b', NOW - 500],
        ],
        [{ userId: 'b', catId: 1 }],
      ),
    ).toEqual({ 1: 1, 2: 1, 3: 0, 4: 0 });
  });

  it('does not count a correct answerer twice', () => {
    expect(count([['a', 1]], [['a', NOW]], [{ userId: 'a', catId: 1 }])).toEqual({
      1: 1,
      2: 0,
      3: 0,
      4: 0,
    });
  });
});
