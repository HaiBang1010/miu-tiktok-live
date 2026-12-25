import type { CareClipState, CatOutfit } from './cat-manifest.js';
import type { Item, RoomEffect } from './gift-config.js';
import type { ConnectionStatus, LiveEvent } from './live-events.js';

/** Team / cat identifier. Each of the 4 teams is represented by one cat. */
export type CatId = 1 | 2 | 3 | 4;
export const CAT_IDS: readonly CatId[] = [1, 2, 3, 4];

/** Whether `value` is a team's cat id, 1–4: for values read from outside the type system (database rows, DOM attributes). */
export function isCatId(value: unknown): value is CatId {
  return (CAT_IDS as readonly unknown[]).includes(value);
}

/** One value per team: `fn` called with each cat id. `byTeam(() => 0)` is a zero per team. */
export function byTeam<T>(fn: (catId: CatId) => T): Record<CatId, T> {
  return Object.fromEntries(CAT_IDS.map((catId) => [catId, fn(catId)])) as Record<CatId, T>;
}

export type BridgeMode = 'mock' | 'tiktok';

export interface CatView {
  id: CatId;
  name: string;
  color: string;
  /** The cat's level from its lifetime cat EXP; changes when a session ends. */
  level: number;
  /** Lifetime cat EXP; grows when a session ends. */
  exp: number;
  /** The cat EXP at which its current level started (0 at level 1); the progress bar's start. */
  levelStartExp: number;
  /** The cat EXP at which its next level starts; the progress bar's end. */
  nextLevelExp: number;
  /** The outfit the cat wears now, the highest its level unlocks; picks its clip folder and tile border. */
  outfitId: string;
  /** Every outfit the cat manifest lists for the cat: unlock level, tile border and the clip states it has. */
  outfits: CatOutfit[];
}

export interface TeamView {
  catId: CatId;
  members: number;
}

export interface BridgeView {
  mode: BridgeMode;
  status: ConnectionStatus;
  detail?: string;
  /** While reconnecting or not live: the retry being waited for; after giving up: the last one. */
  attempt?: number;
  maxAttempts?: number;
}

/**
 * Whether the host may restart the bridge ("Kết nối lại"): only once nothing is
 * retrying, after it gave up (`error`) or stopped. While it retries on its own
 * (`reconnecting`, `notLive`) a restart would reset the attempt count, and each
 * attempt costs a signing request, so admin hides the button and core ignores
 * the command.
 */
export function canRestartBridge(bridge: BridgeView): boolean {
  return bridge.status === 'error' || bridge.status === 'disconnected';
}

/**
 * Phases of the session machine. A paused session keeps the phase it was paused
 * in and sets `SessionView.paused`.
 */
export type SessionState =
  | 'idle'
  | 'lobby'
  | 'answering'
  | 'reveal'
  | 'celebrate'
  | 'intermission'
  | 'summary';

export interface SessionView {
  state: SessionState;
  /**
   * Number of the current or last round in this session; 0 before the first
   * round. A round discarded by End is not counted.
   */
  roundNumber: number;
  /** Whether intermission moves on to the next round by itself. */
  autoAdvance: boolean;
  /** The host paused the game; `state` is the phase it was paused in, frozen. */
  paused: boolean;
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
  /** Round score per team (points ÷ √active team members, with the comeback multiplier). */
  teamScores: Record<CatId, number>;
  /** Teams that got the comeback multiplier this round. */
  comebackCatIds: CatId[];
  /** Team with the highest round score; null when nobody answered correctly. */
  winnerCatId: CatId | null;
  /** The round's best players by points (at most 5). */
  topPlayers: PlayerResultView[];
}

/**
 * Which clip a cat plays: its game state (idle, dance, sad) or a care action
 * (eat, play, groom). A room event makes the cats dance.
 */
export type CatPlayState = 'idle' | 'dance' | 'sad' | CareClipState;

export interface TeamStandingView {
  catId: CatId;
  /** Sum of the team's round scores in this session. */
  sessionScore: number;
  roundsWon: number;
}

/** Team session scores and the session's top players, shown during intermission. */
export interface LeaderboardView {
  /** All four teams, best first: session score, then rounds won, then cat id. */
  teams: TeamStandingView[];
  /** At most 5 players by session points; `catId` is the team they last scored for. */
  players: PlayerResultView[];
}

/** The outcome of a session, shown during `summary`. */
export interface SessionResultView {
  /** All four teams, best first, with their session score and rounds won. */
  teams: TeamStandingView[];
  /**
   * The session winners: highest session score, ties broken by rounds won,
   * remaining ties shared. Empty when no team scored.
   */
  winnerCatIds: CatId[];
  /** At most 5 players by session points. */
  players: PlayerResultView[];
  /** Rounds played to the end (a round discarded by End is not counted). */
  rounds: number;
  /** Cat EXP each cat earned from this session: its team's session score with the winner bonus. */
  catExpGained: Record<CatId, number>;
  /** Cats that reached a new level from this session, in cat id order, with the level reached. */
  levelUps: CatLevelUpView[];
}

export interface CatLevelUpView {
  catId: CatId;
  level: number;
  /** The outfit this level-up unlocks, which the cat wears once its level-up clip has played; null when it unlocks none. */
  outfitId: string | null;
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

/**
 * A session core found on startup that the host never ended (core crashed or
 * was stopped). The host chooses to resume it or end it.
 */
export interface UnfinishedSessionView {
  sessionId: number;
  /** Epoch ms. */
  startedAt: number;
  /** Rounds stored by the last checkpoint; later rounds were lost. */
  rounds: number;
}

/**
 * Whether the content zone in `state` has the head keeper page ("Sen chính
 * tuần này") as its second page: the waiting screen (idle, lobby) and the
 * summary. Core refreshes the head keepers on entering these states.
 */
export function hasHeadKeeperPage(state: SessionState): boolean {
  return state === 'idle' || state === 'lobby' || state === 'summary';
}

/**
 * A cat's head keeper ("Sen chính"): the player with the most correct answers
 * for that cat's team in the current week.
 */
export interface HeadKeeperView {
  userId: string;
  /** Sanitized. */
  nickname: string;
  correctAnswers: number;
}

/**
 * A room event the four cats are dancing to: the stage plays its effect
 * behind the panels and cat tiles from `startedAt` until `endsAt`
 * (`care.actionSeconds` later), unless the game's own moment cuts it short.
 */
export interface RoomEventView {
  /**
   * Numbered from 1 in the order room events arrive since core started. A
   * room event cut short plays again later in full with the same id.
   */
  id: number;
  /** The room-event item. */
  itemId: string;
  effect: RoomEffect;
  /** Epoch ms. */
  startedAt: number;
  /** Epoch ms. */
  endsAt: number;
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
  /** The leaderboard as last published (at intermission); all zero before the first round. */
  leaderboard: LeaderboardView;
  /** The clip each cat is playing, care actions included. */
  catPlay: Record<CatId, CatPlayState>;
  /** The item of the care action each cat is playing (a room event's item while it dances for one); null otherwise. */
  catItems: Record<CatId, string | null>;
  /** The room event the four cats are dancing to; null otherwise. */
  roomEvent: RoomEventView | null;
  /** The session's outcome during `summary`; null otherwise. */
  sessionResult: SessionResultView | null;
  /** Waiting for the host to resume or end a session left unfinished; null otherwise. */
  unfinishedSession: UnfinishedSessionView | null;
  /** Open host warnings, one per kind, oldest first. */
  warnings: AdminWarning[];
  /** The host's audio settings; in core's memory only (a core restart returns to the config defaults). */
  audio: AudioSettings;
  /**
   * Each cat's head keeper this week, null for a cat nobody answered correctly
   * for; refreshed on entering `idle`, `lobby` and `summary`.
   */
  headKeepers: Record<CatId, HeadKeeperView | null>;
}

/** The host's audio controls, set from admin and followed by the stage's audio player. */
export interface AudioSettings {
  /** The background music loop plays; SFX play either way. */
  musicOn: boolean;
  /** 0–1; multiplies the music's and every SFX cue's own volume. */
  masterVolume: number;
}

/** Kinds of toast core sends with its text already written; nickname-bearing notices have their own events. */
export type ToastKind = 'gift' | 'info';

/** Problems the host should act on, shown in the admin panel. */
export type AdminWarningKind = 'questionBankExhausted' | 'streamEnded' | 'audioBlocked';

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
  /**
   * A viewer followed the channel. `nickname` is sanitized; the overlay writes
   * the toast and cuts the nickname. Transient: not in the snapshot.
   */
  | { type: 'viewer.followed'; userId: string; nickname: string }
  | { type: 'session.state'; session: SessionView }
  /** A round's answer window opened. `round.result` is null. */
  | { type: 'round.opened'; round: RoundView }
  /** Answered counts changed during the answer window. */
  | { type: 'round.tick'; roundId: string; answeredByTeam: Record<CatId, number> }
  /** The answer window closed: correct answer, round scores, round winner and top players. */
  | { type: 'round.closed'; roundId: string; result: RoundResultView }
  /** Something the host should act on; rendered by admin, ignored by stage. */
  | { type: 'admin.warning'; warning: AdminWarning }
  /** The problem behind a warning is gone (e.g. the host ended the session after the stream stopped). */
  | { type: 'admin.warningCleared'; kind: AdminWarningKind }
  /** The host changed the music switch or the master volume. */
  | { type: 'audio.settings'; audio: AudioSettings }
  /** The unfinished-session prompt appeared (on startup) or was resolved (null). */
  | { type: 'session.unfinished'; unfinished: UnfinishedSessionView | null }
  /**
   * A cat switches clip: at celebrate the round winner dances and the other cats
   * look sad; through summary the session winners dance and the others look sad
   * (all idle with no session winner); otherwise, and while the host pauses,
   * every cat is idle. A care action (eat, play, groom, or a room event's
   * dance) shows instead for its length, except through celebrate and summary.
   * `itemId` is the care action's item (the room event's item for its dance);
   * null for a game state.
   */
  | { type: 'cat.play'; catId: CatId; state: CatPlayState; outfitId: string; itemId: string | null }
  /**
   * All four cats started dancing to a room event (sent after their `cat.play`):
   * the stage plays its effect and the `roomEvent` SFX.
   */
  | { type: 'roomEvent.started'; roomEvent: RoomEventView }
  /** The cats stopped dancing to room event `id`: it ran its length, or celebrate or summary cut it short. */
  | { type: 'roomEvent.ended'; id: number }
  /**
   * The week's head keepers, refreshed on entering `idle`, `lobby` and
   * `summary` (the summary counts the session that just ended).
   */
  | { type: 'headKeepers.updated'; headKeepers: Record<CatId, HeadKeeperView | null> }
  /** Published at intermission, and reset to zero when the session returns to idle. */
  | { type: 'leaderboard'; leaderboard: LeaderboardView }
  /** The host ended the session: emitted on entering `summary`. */
  | { type: 'session.result'; result: SessionResultView }
  /**
   * Every cat with its cat EXP and level after the session that just ended; sent
   * on entering `summary`, before any `cat.levelup`. Each cat still wears the
   * outfit it wore before: a newly unlocked one follows in `cat.outfit`.
   */
  | { type: 'cats.updated'; cats: CatView[] }
  /**
   * A cat reached a new level from the EXP of the session that just ended; `level`
   * is the new level, `outfitId` the outfit it unlocks (null for none). Core sends
   * every level-up of a session back to back, before any `cat.outfit`.
   */
  | ({ type: 'cat.levelup' } & CatLevelUpView)
  /**
   * A cat now wears a newly unlocked outfit; sent after the session's level-ups.
   * The stage keeps the old outfit until the cat's level-up clip has played.
   */
  | { type: 'cat.outfit'; catId: CatId; outfitId: string }
  /**
   * One grouped line per round asking viewers without a team to comment 1–4.
   * `nicknames` are sanitized and capped; `others` counts the rest. Transient: not in the snapshot.
   */
  | { type: 'team.reminder'; nicknames: string[]; others: number }
  /**
   * The `!diem` card for one team member: session points and rank within their
   * team (tied players share a rank). `nickname` is sanitized. Transient: not in the snapshot.
   */
  | {
      type: 'player.score';
      userId: string;
      nickname: string;
      catId: CatId;
      points: number;
      rank: number;
    }
  /**
   * A gift streak ended. A team member's gift became `item` for their cat
   * (`catId`); a viewer without a team gets `catId` and `item` null, and the
   * overlay thanks them and reminds them to join. `nickname` is sanitized; the
   * overlay writes the toast and cuts the nickname. Transient: not in the snapshot.
   */
  | { type: 'gift.received'; userId: string; nickname: string; catId: CatId | null; item: Item | null }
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
