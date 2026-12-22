import { CAT_IDS, type CatId } from '@miu/shared';
import type { GameConfig } from '../config.js';

type ScoringRules = Pick<GameConfig['scoring'], 'correctPoints' | 'speedBonus'>;

/**
 * Points for a correct answer. `rank` is the answer's 0-based position among
 * the round's correct answers across the whole room, in the order core
 * received the comments; the first ranks earn the speed bonus.
 */
export function pointsForCorrectAnswer(rank: number, scoring: ScoringRules): number {
  return scoring.correctPoints + (scoring.speedBonus[rank] ?? 0);
}

export interface TeamRoundInput {
  /** Sum of the points the team's players earned in this round. */
  points: number;
  /** Active team members at the end of the answer window. */
  activeTeamMembers: number;
}

/** Scores are kept to two decimals so ties and sums stay exact enough to compare. */
export function roundToHundredths(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Round score per team: points ÷ √(active team members), times the comeback
 * multiplier for the comeback teams. The denominator is never below 1.
 */
export function roundScores(
  teams: Record<CatId, TeamRoundInput>,
  comeback: readonly CatId[],
  comebackMultiplier: number,
): Record<CatId, number> {
  const scores: Record<CatId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const catId of CAT_IDS) {
    const { points, activeTeamMembers } = teams[catId];
    const multiplier = comeback.includes(catId) ? comebackMultiplier : 1;
    scores[catId] = roundToHundredths(
      (points / Math.sqrt(Math.max(activeTeamMembers, 1))) * multiplier,
    );
  }
  return scores;
}

/**
 * Teams tied for the lowest session score going into a round; they get the
 * comeback multiplier. None when all four teams are tied.
 */
export function comebackTeams(sessionScores: Record<CatId, number>): CatId[] {
  const lowest = Math.min(...CAT_IDS.map((id) => sessionScores[id]));
  const last = CAT_IDS.filter((id) => sessionScores[id] === lowest);
  return last.length === CAT_IDS.length ? [] : last;
}
