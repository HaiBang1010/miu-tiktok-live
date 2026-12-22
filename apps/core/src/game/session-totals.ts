import { CAT_IDS, byTeam, type CatId, type PlayerResultView, type RoundResultView } from '@miu/shared';
import { roundToHundredths } from './scoring.js';

/** What the session's rounds add up to: restored when End discards a revealed round. */
export interface SessionTotals {
  sessionScores: Record<CatId, number>;
  roundsWon: Record<CatId, number>;
  /** Session points per player, in the order players first scored. */
  playerPoints: Map<string, PlayerResultView>;
}

/** The totals of a session with no rounds yet. */
export function emptySessionTotals(): SessionTotals {
  return { sessionScores: byTeam(() => 0), roundsWon: byTeam(() => 0), playerPoints: new Map() };
}

/** A copy that later rounds added to `totals` don't change. */
export function copySessionTotals(totals: SessionTotals): SessionTotals {
  return {
    sessionScores: { ...totals.sessionScores },
    roundsWon: { ...totals.roundsWon },
    playerPoints: new Map(totals.playerPoints),
  };
}

/** The part of a round's result that adds to the session totals. */
export type RoundContribution = Pick<RoundResultView, 'teamScores' | 'winnerCatId' | 'correctPlayers'>;

/** Adds a played round's scores, round winner and player points to `totals`. */
export function addRoundToTotals(totals: SessionTotals, result: RoundContribution): void {
  for (const catId of CAT_IDS) {
    totals.sessionScores[catId] = roundToHundredths(totals.sessionScores[catId] + result.teamScores[catId]);
  }
  if (result.winnerCatId !== null) totals.roundsWon[result.winnerCatId] += 1;
  for (const p of result.correctPlayers) {
    const total = (totals.playerPoints.get(p.userId)?.points ?? 0) + p.points;
    totals.playerPoints.set(p.userId, { ...p, points: total });
  }
}
