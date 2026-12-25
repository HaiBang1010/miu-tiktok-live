import { byTeam, type CatId } from '@miu/shared';
import type { GameConfig } from '../config.js';

type LevelRules = Pick<GameConfig['progression'], 'levelBase' | 'levelExponent'>;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Cat EXP each cat gains when a session ends: its team's session score, times
 * (1 + `winnerBonus`) for every session winner. Rounded to whole EXP.
 */
export function catExpGains(
  sessionScores: Record<CatId, number>,
  winnerCatIds: readonly CatId[],
  winnerBonus: number,
): Record<CatId, number> {
  return byTeam((catId) => {
    const bonus = winnerCatIds.includes(catId) ? 1 + winnerBonus : 1;
    return Math.round(sessionScores[catId] * bonus);
  });
}

/** EXP needed to reach `level` (2 and up): `levelBase × level^levelExponent`. */
function levelThreshold(level: number, rules: LevelRules): number {
  return rules.levelBase * level ** rules.levelExponent;
}

/** A cat's level for its lifetime EXP: level 1 at 0 EXP, level n from its threshold on. */
export function levelForExp(exp: number, rules: LevelRules): number {
  let level = 1;
  while (exp >= levelThreshold(level + 1, rules)) level += 1;
  return level;
}

/** The first whole EXP at which a cat is at `level`: 0 for level 1, its threshold rounded up after that. */
export function levelStartExp(level: number, rules: LevelRules): number {
  return level <= 1 ? 0 : Math.ceil(levelThreshold(level, rules));
}

/**
 * The outfit a cat at `level` wears: the one with the highest unlock level at
 * or below it. The cat manifest guarantees an outfit unlocking at level 1.
 */
export function outfitForLevel<T extends { unlockLevel: number }>(outfits: readonly T[], level: number): T {
  let worn: T | undefined;
  for (const outfit of outfits) {
    if (outfit.unlockLevel <= level && (!worn || outfit.unlockLevel > worn.unlockLevel)) worn = outfit;
  }
  if (!worn) throw new Error(`no outfit unlocks at level ${level} or below`);
  return worn;
}

/**
 * The weekly leaderboard week a moment belongs to: the date (YYYY-MM-DD) of
 * the Monday that starts it, with weeks starting Monday 00:00 at
 * `utcOffsetHours` (not the machine's time zone).
 */
export function weekKey(ms: number, utcOffsetHours: number): string {
  const local = new Date(ms + utcOffsetHours * HOUR_MS);
  // getUTCDay: Sunday 0 … Saturday 6; days since Monday.
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = new Date(local.getTime() - sinceMonday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

/** Epoch ms of Monday 00:00 at `utcOffsetHours` that starts the week `ms` falls in. */
export function weekStart(ms: number, utcOffsetHours: number): number {
  return Date.parse(`${weekKey(ms, utcOffsetHours)}T00:00:00Z`) - utcOffsetHours * HOUR_MS;
}

/** A player's EXP: lifetime, and for the week `weekKey`. */
export interface PlayerExp {
  total: number;
  week: number;
  weekKey: string;
}

/**
 * Adds a player's session points (`gain`) to their EXP. Weekly EXP counts the
 * session in the week it started (`sessionWeek`): a new week starts it over, and
 * a session from a week already past adds to lifetime EXP only.
 */
export function addPlayerExp(current: PlayerExp | null, gain: number, sessionWeek: string): PlayerExp {
  if (!current || sessionWeek > current.weekKey) {
    return { total: (current?.total ?? 0) + gain, week: gain, weekKey: sessionWeek };
  }
  if (sessionWeek < current.weekKey) return { ...current, total: current.total + gain };
  return { ...current, total: current.total + gain, week: current.week + gain };
}
