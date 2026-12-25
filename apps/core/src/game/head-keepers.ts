import { byTeam, type CatId, type HeadKeeperView } from '@miu/shared';
import { weekKey } from './progression.js';

/** One correct answer (or the one correct fill-in guess) a player gave for a team. */
export interface CorrectAnswer {
  userId: string;
  nickname: string;
  /** The team the player answered for. */
  catId: CatId;
  /** Epoch ms. */
  answeredAt: number;
}

interface Tally {
  userId: string;
  nickname: string;
  count: number;
  /** When the player reached `count`. */
  reachedAt: number;
}

/**
 * Each cat's head keeper for the week `now` falls in (weeks start Monday 00:00
 * at `utcOffsetHours`): the player with the most correct answers for that cat's
 * team that week, ties going to whoever reached that count first. A correct
 * answer counts only for the team it was given for. Null for a cat nobody
 * answered correctly for. Nicknames are passed through as given.
 */
export function headKeepers(
  answers: readonly CorrectAnswer[],
  now: number,
  utcOffsetHours: number,
): Record<CatId, HeadKeeperView | null> {
  const week = weekKey(now, utcOffsetHours);
  const inWeek = answers
    .filter((a) => weekKey(a.answeredAt, utcOffsetHours) === week)
    .sort((a, b) => a.answeredAt - b.answeredAt);
  const tallies = byTeam(() => new Map<string, Tally>());
  for (const a of inWeek) {
    const team = tallies[a.catId];
    const tally = team.get(a.userId);
    team.set(a.userId, { userId: a.userId, nickname: a.nickname, count: (tally?.count ?? 0) + 1, reachedAt: a.answeredAt });
  }
  return byTeam((catId) => {
    let best: Tally | null = null;
    for (const t of tallies[catId].values()) {
      if (!best || t.count > best.count || (t.count === best.count && t.reachedAt < best.reachedAt)) best = t;
    }
    return best && { userId: best.userId, nickname: best.nickname, correctAnswers: best.count };
  });
}
