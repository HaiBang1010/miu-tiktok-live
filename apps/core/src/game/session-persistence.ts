import { CAT_IDS, byTeam, type CatId } from '@miu/shared';
import type { GameConfig } from '../config.js';
import type { CatProgress, CompletedRound, GameStore, SessionProgress } from '../store/index.js';
import { catExpGains, levelForExp, weekKey } from './progression.js';
import type { SessionTotals } from './session-totals.js';
import type { Membership } from './teams.js';

/** A player as seen in this session: raw nickname (stored, never shown) and when. */
export interface Sighting {
  nickname: string;
  firstSeenAt: number;
  lastSeenAt: number;
}

/** What the store keeps of a running session, as the engine tracks it. */
export interface SessionRecord {
  sessionId: number;
  startedAt: number;
  /** Rounds of this session played through to intermission. */
  completedRounds: readonly CompletedRound[];
  memberships: ReadonlyMap<string, Membership>;
  /** When each team member first joined a team this session. */
  joinedAt: ReadonlyMap<string, number>;
  /** Team members seen this session, stored as players. */
  sightings: ReadonlyMap<string, Sighting>;
}

/** The session's progress as the store keeps it; End adds the ending. */
export function sessionProgress(
  record: SessionRecord,
  discardedRounds: readonly number[] = [],
): SessionProgress {
  return {
    sessionId: record.sessionId,
    rounds: [...record.completedRounds],
    discardedRounds: [...discardedRounds],
    memberships: [...record.memberships].map(([userId, m]) => ({
      userId,
      catId: m.catId,
      switches: m.switches,
      joinedAt: record.joinedAt.get(userId) ?? record.startedAt,
    })),
    players: [...record.sightings].map(([userId, seen]) => ({ userId, ...seen })),
  };
}

/** How a session ended, from its completed rounds only. */
export interface EndedSession {
  totals: SessionTotals;
  winnerCatIds: CatId[];
  endedAt: number;
  /** Rounds End cut short or a crash lost; they count for nothing. */
  discardedRounds: readonly number[];
}

export interface ProgressionResult {
  /** Every cat's lifetime EXP and level after the session. */
  cats: Record<CatId, CatProgress>;
  /** Cat EXP each cat earned from the session. */
  catExpGained: Record<CatId, number>;
  /** Cats that reached a new level, in cat id order. */
  levelUps: { catId: CatId; level: number }[];
}

/**
 * Stores the ended session, grows each cat's EXP by its team's session score
 * (with the session winner bonus) and each player's EXP by their session
 * points. Returns every cat's new progress and the cats that levelled up.
 */
export function saveEndedSession(
  store: GameStore,
  rules: GameConfig['progression'],
  record: SessionRecord,
  ended: EndedSession,
  catProgress: Readonly<Record<CatId, CatProgress>>,
): ProgressionResult {
  const gains = catExpGains(ended.totals.sessionScores, ended.winnerCatIds, rules.sessionWinnerBonus);
  const cats = byTeam((id): CatProgress => {
    const exp = catProgress[id].exp + gains[id];
    return { id, exp, level: levelForExp(exp, rules) };
  });

  store.saveSession(sessionProgress(record, ended.discardedRounds), {
    endedAt: ended.endedAt,
    winnerCatIds: ended.winnerCatIds,
    cats: CAT_IDS.map((id) => cats[id]),
    playerExp: [...ended.totals.playerPoints.values()].map((p) => ({ userId: p.userId, gain: p.points })),
    weekKey: weekKey(record.startedAt, rules.weeklyResetUtcOffsetHours),
  });

  const levelUps = CAT_IDS.filter((id) => cats[id].level > catProgress[id].level).map((catId) => ({
    catId,
    level: cats[catId].level,
  }));
  return { cats, catExpGained: gains, levelUps };
}
