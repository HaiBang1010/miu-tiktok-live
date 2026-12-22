import type { Sanitize } from '../moderation.js';
import type { CompletedRound, SessionCheckpoint } from '../store/index.js';
import { addRoundToTotals, emptySessionTotals, type SessionTotals } from './session-totals.js';
import type { Membership } from './teams.js';

/** A session brought back from its last checkpoint after a crash. */
export interface RestoredSession {
  sessionId: number;
  startedAt: number;
  memberships: Map<string, Membership>;
  /** When each team member first joined a team this session. */
  joinedAt: Map<string, number>;
  completedRounds: CompletedRound[];
  /** The highest round number the checkpoint stored; 0 when none. */
  roundNumber: number;
  totals: SessionTotals;
}

export type RecoveryChoice = 'resume' | 'end';

/** How the engine carries on with a session found unfinished on startup. */
export interface RecoveryPlan {
  session: RestoredSession;
  /** The session state to recover into. */
  into: 'lobby' | 'intermission' | 'summary';
  /** Rounds lost since the checkpoint to delete from the store now (Resume forgets them). */
  dropRounds: number[];
  /** Rounds lost since the checkpoint that End marks discarded. */
  lostRounds: number[];
}

/**
 * The host's answer to the startup prompt. Both choices restore the session
 * from its last checkpoint. Resume forgets the rounds lost since then and
 * carries on in the lobby or intermission; End ends the session at once,
 * saving EXP from the checkpoint.
 */
export function planRecovery(
  checkpoint: SessionCheckpoint,
  choice: RecoveryChoice,
  sanitize: Sanitize,
): RecoveryPlan {
  const resume = choice === 'resume';
  return {
    session: restoreSession(checkpoint, sanitize),
    into: resume ? (checkpoint.rounds.length > 0 ? 'intermission' : 'lobby') : 'summary',
    dropRounds: resume ? [...checkpoint.lostRounds] : [],
    lostRounds: resume ? [] : [...checkpoint.lostRounds],
  };
}

/** Rebuilds a session's teams, session totals and round count from its checkpoint. */
export function restoreSession(checkpoint: SessionCheckpoint, sanitize: Sanitize): RestoredSession {
  const memberships = new Map<string, Membership>();
  const joinedAt = new Map<string, number>();
  for (const m of checkpoint.memberships) {
    memberships.set(m.userId, { catId: m.catId, switches: m.switches });
    joinedAt.set(m.userId, m.joinedAt);
  }
  const totals = emptySessionTotals();
  for (const round of checkpoint.rounds) {
    const correctPlayers = round.answers
      .filter((a) => a.correct)
      .map(({ userId, catId, points }) => ({
        userId,
        nickname: sanitize(checkpoint.nicknames.get(userId) ?? userId),
        catId,
        points,
      }));
    addRoundToTotals(totals, { teamScores: round.teamScores, winnerCatId: round.winnerCatId, correctPlayers });
  }
  return {
    sessionId: checkpoint.sessionId,
    startedAt: checkpoint.startedAt,
    memberships,
    joinedAt,
    completedRounds: [...checkpoint.rounds],
    roundNumber: Math.max(0, ...checkpoint.rounds.map((r) => r.number)),
    totals,
  };
}
