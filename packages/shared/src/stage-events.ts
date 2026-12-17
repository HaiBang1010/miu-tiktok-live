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

/** Full state sent to a client when it connects or detects a `seq` gap. */
export interface GameSnapshot {
  cats: CatView[];
  teams: TeamView[];
  viewers: number;
  bridge: BridgeView;
}

export type ToastKind = 'follow' | 'gift' | 'info';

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
