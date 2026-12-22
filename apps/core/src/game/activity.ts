import type { CatId } from '@miu/shared';

export interface ActiveTeamMembersInput {
  /** Every team member and the team they belong to now. */
  members: Iterable<readonly [userId: string, catId: CatId]>;
  /**
   * When each player last made a chat comment (team commands included). Answer
   * comments are not recorded here, so a wrong answer never adds a player to the
   * denominator and never lowers the team's round score.
   */
  lastCommentAt: ReadonlyMap<string, number>;
  /** Players who answered correctly this round, with the team they answered for. */
  scorers: Iterable<{ userId: string; catId: CatId }>;
  now: number;
  windowMs: number;
}

/**
 * Active team members per team: members who commented within the window, plus
 * every correct answerer for the team they answered for (so a team with a
 * correct answer never has zero active members).
 */
export function activeTeamMembers(input: ActiveTeamMembersInput): Record<CatId, number> {
  const active: Record<CatId, Set<string>> = { 1: new Set(), 2: new Set(), 3: new Set(), 4: new Set() };
  for (const [userId, catId] of input.members) {
    const last = input.lastCommentAt.get(userId);
    if (last !== undefined && input.now - last <= input.windowMs) active[catId].add(userId);
  }
  for (const { userId, catId } of input.scorers) active[catId].add(userId);
  return { 1: active[1].size, 2: active[2].size, 3: active[3].size, 4: active[4].size };
}
