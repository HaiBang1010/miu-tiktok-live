import { CAT_IDS, type CatId } from '@miu/shared';

/**
 * The round winner: the highest round score among teams with a correct answer,
 * ties going to the team whose correct answer core received first. `correctOrder`
 * lists the team of every correct answer in arrival order. Null when nobody
 * answered correctly.
 */
export function roundWinner(
  scores: Record<CatId, number>,
  correctOrder: readonly CatId[],
): CatId | null {
  let winner: CatId | null = null;
  for (const catId of new Set(correctOrder)) {
    if (winner === null || scores[catId] > scores[winner]) winner = catId;
  }
  return winner;
}

/**
 * The session winners: the teams with the highest session score, ties broken
 * by rounds won; teams still tied share the win. Empty when no team scored.
 * Returned in cat id order.
 */
export function sessionWinners(
  sessionScores: Record<CatId, number>,
  roundsWon: Record<CatId, number>,
): CatId[] {
  const best = Math.max(...CAT_IDS.map((catId) => sessionScores[catId]));
  if (best <= 0) return [];
  const leaders = CAT_IDS.filter((catId) => sessionScores[catId] === best);
  const mostRoundsWon = Math.max(...leaders.map((catId) => roundsWon[catId]));
  return leaders.filter((catId) => roundsWon[catId] === mostRoundsWon);
}
