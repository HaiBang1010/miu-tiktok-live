import type { ConnectionStatus, LiveEvent } from './live-events.js';

/** Team / cat identifier. Each of the 4 teams is represented by one cat. */
export type CatId = 1 | 2 | 3 | 4;
export const CAT_IDS: readonly CatId[] = [1, 2, 3, 4];

export type BridgeMode = 'mock' | 'tiktok';

export interface CatView {
  id: CatId;
  name: string;
  color: string;
}

export interface TeamView {
  catId: CatId;
  members: number;
}

export interface BridgeView {
  mode: BridgeMode;
  status: ConnectionStatus;
  detail?: string;
}

/** States of the session machine (paused and summary come later). */
export type SessionState = 'idle' | 'lobby' | 'answering' | 'reveal' | 'celebrate' | 'intermission';

export interface SessionView {
  state: SessionState;
  /** Number of the current or last round in this session; 0 before the first round. */
  roundNumber: number;
}

/** Letters of a multiple-choice question, in choice order. */
export const CHOICE_LETTERS = ['A', 'B', 'C', 'D'] as const;
export type ChoiceLetter = (typeof CHOICE_LETTERS)[number];

export interface PlayerResultView {
  userId: string;
  /** Sanitized. */
  nickname: string;
  /** The team the player answered for. */
  catId: CatId;
  points: number;
}

export interface RoundResultView {
  /** The correct letter of a multiple-choice question, or the answer of a fill-in question. */
  answer: string;
  /** Players who answered correctly, in the order core received their answers. */
  correctPlayers: PlayerResultView[];
}

export interface RoundView {
  roundId: string;
  number: number;
  prompt: string;
  /** Choices A–D in order; null for a fill-in question. */
  choices: string[] | null;
  /** Guesses each team member gets on a fill-in question; null for multiple choice. */
  guessLimit: number | null;
  /** Epoch ms when the answer window closes. */
  endsAt: number;
  /** Team members who have answered so far, per team. */
  answeredByTeam: Record<CatId, number>;
  /** Present once the answer window has closed. */
  result: RoundResultView | null;
}

/** Full state sent to a client when it connects or detects a `seq` gap. */
export interface GameSnapshot {
  cats: CatView[];
  teams: TeamView[];
  viewers: number;
  bridge: BridgeView;
  session: SessionView;
  /** The current round from the moment it opens until intermission; null otherwise. */
  round: RoundView | null;
}

export type ToastKind = 'follow' | 'gift' | 'info';

/** Problems the host should act on, shown in the admin panel. */
export type AdminWarningKind = 'questionBankExhausted';

export interface AdminWarning {
  kind: AdminWarningKind;
  /** Host-facing text from the locale file. */
  text: string;
}

/**
 * Events core pushes to stage and admin. The overlay only renders these;
 * it never computes game state on its own.
 */
export type StageEvent =
  | { type: 'state.snapshot'; snapshot: GameSnapshot }
  | { type: 'team.joined'; userId: string; nickname: string; catId: CatId; switched: boolean }
  | { type: 'teams.updated'; teams: TeamView[] }
  | { type: 'viewers.updated'; count: number }
  | { type: 'bridge.status'; bridge: BridgeView }
  | { type: 'toast'; kind: ToastKind; text: string }
  | { type: 'session.state'; session: SessionView }
  /** A round's answer window opened. `round.result` is null. */
  | { type: 'round.opened'; round: RoundView }
  /** Answered counts changed during the answer window. */
  | { type: 'round.tick'; roundId: string; answeredByTeam: Record<CatId, number> }
  /** The answer window closed: correct answer and who got it right. */
  | { type: 'round.closed'; roundId: string; result: RoundResultView }
  /** Something the host should act on; rendered by admin, ignored by stage. */
  | { type: 'admin.warning'; warning: AdminWarning }
  /**
   * One grouped line per round asking viewers without a team to comment 1–4.
   * `nicknames` are sanitized and capped; `others` counts the rest. Transient: not in the snapshot.
   */
  | { type: 'team.reminder'; nicknames: string[]; others: number }
  /** Raw (already sanitized) live event, for the admin log and the stage debug panel. */
  | { type: 'debug.event'; event: LiveEvent };

export type StageEventType = StageEvent['type'];

/** Wire format of every message core sends over WebSocket. */
export interface StageEnvelope {
  /**
   * Increasing sequence number. A snapshot carries the seq of the last event it
   * already includes, so the next event is always `seq + 1`.
   */
  seq: number;
  event: StageEvent;
}
