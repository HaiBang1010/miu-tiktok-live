import { CAT_IDS, type CatId, type PlayerResultView, type TeamStandingView } from '@miu/shared';

/** How many players the round result and the leaderboard show. */
export const TOP_PLAYERS_LIMIT = 5;

/** All four teams, best first: session score, then rounds won, then cat id. */
export function rankTeams(
  sessionScores: Record<CatId, number>,
  roundsWon: Record<CatId, number>,
): TeamStandingView[] {
  return CAT_IDS.map((catId) => ({
    catId,
    sessionScore: sessionScores[catId],
    roundsWon: roundsWon[catId],
  })).sort(
    (a, b) => b.sessionScore - a.sessionScore || b.roundsWon - a.roundsWon || a.catId - b.catId,
  );
}

/** Players with points, most points first; on a tie the earlier player in `players` comes first. */
export function topPlayers(
  players: Iterable<PlayerResultView>,
  limit: number,
): PlayerResultView[] {
  return [...players]
    .filter((p) => p.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit);
}

/**
 * A player's rank within their team by session points: 1 plus the number of
 * teammates with more points, so tied players share a rank.
 */
export function rankInTeam(points: number, teammatePoints: Iterable<number>): number {
  let rank = 1;
  for (const other of teammatePoints) if (other > points) rank += 1;
  return rank;
}
