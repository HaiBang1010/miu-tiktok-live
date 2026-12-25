import { CAT_IDS, byTeam, type CareCategory, type CareClipState, type CatId, type RoomEventItem } from '@miu/shared';
import type { Clock, TimerHandle } from '../clock.js';

/** The clip a cat plays for an item of each care category. */
const CARE_CLIPS: Record<CareCategory, CareClipState> = { food: 'eat', toy: 'play', grooming: 'groom' };

/** What a cat shows while a care action plays: its care clip, or the dance of a room event. */
export type CareActionState = CareClipState | 'dance';

/** A care action playing or waiting: the clip it shows and the item it is for. */
export interface CareAction {
  state: CareActionState;
  /** The item given: a care item, or the room event the cats dance for. */
  itemId: string;
}

/** A room event received: numbered from 1 in the order they arrive since core started. */
export interface RoomEventTurn {
  id: number;
  item: RoomEventItem;
}

/** A room event the four cats are dancing to, from `startedAt` until `endsAt` (epoch ms). */
export interface DancingRoomEvent extends RoomEventTurn {
  startedAt: number;
  endsAt: number;
}

export interface CareActionsOptions {
  clock: Clock;
  /** Care actions one cat can have waiting, not counting the one playing. */
  maxQueued: number;
  /** How long each care action (and each room event) plays. */
  actionMs: number;
  /** A cat started or stopped a care action; `playing(catId)` says which, if any. */
  changed: (catId: CatId) => void;
  /** All four cats started dancing to a room event (after `changed` for each). */
  roomEventStarted: (roomEvent: DancingRoomEvent) => void;
  /** The cats stopped dancing to a room event: it ran its length, or the game's own moment cut it short. */
  roomEventEnded: (roomEvent: DancingRoomEvent) => void;
}

/**
 * Every cat's care actions: one at a time per cat, from its own queue. A room
 * event goes ahead of every care action waiting and makes all four cats dance
 * together, once each of them has finished the care action it is playing.
 * Through the game's own moments (`hold` to `release`) nothing plays.
 */
export class CareActions {
  private readonly queues = byTeam((): CareAction[] => []);
  private readonly current = byTeam((): CareAction | null => null);
  /** One timer per cat playing a care action. */
  private readonly timers = byTeam((): TimerHandle | null => null);
  /** The one timer of the room event all four cats are dancing to. */
  private roomEventTimer: TimerHandle | null = null;
  /** Room events waiting, oldest first; they go ahead of every queue. */
  private readonly roomEvents: RoomEventTurn[] = [];
  /** The room event all four cats are dancing to; null when none. */
  private dancingTo: DancingRoomEvent | null = null;
  private nextRoomEventId = 1;
  /** Set through the game's own moments (celebration, summary), when nothing plays. */
  private held = false;

  constructor(private readonly options: CareActionsOptions) {}

  /** The care action a cat is playing; null when it shows its game state. */
  playing(catId: CatId): CareAction | null {
    return this.current[catId];
  }

  /**
   * Queues the care action for an item of `category`. Returns false, adding
   * nothing, when the cat already has the most care actions waiting.
   */
  add(catId: CatId, item: { id: string; category: CareCategory }): boolean {
    if (this.queues[catId].length >= this.options.maxQueued) return false;
    this.queues[catId].push({ state: CARE_CLIPS[item.category], itemId: item.id });
    this.advance();
    return true;
  }

  /** Queues a room event ahead of every care action waiting; a full queue never refuses one. */
  addRoomEvent(item: RoomEventItem): void {
    this.roomEvents.push({ id: this.nextRoomEventId, item });
    this.nextRoomEventId += 1;
    this.advance();
  }

  /**
   * The game's own moment begins: whatever plays stops and goes back to the
   * front of its queue, to play again in full, and nothing starts until `release`.
   */
  hold(): void {
    this.held = true;
    const stopped = CAT_IDS.filter((catId) => this.current[catId] !== null);
    const cutShort = this.dancingTo;
    if (this.roomEventTimer !== null) {
      this.options.clock.clearTimeout(this.roomEventTimer);
      this.roomEventTimer = null;
    }
    if (cutShort) {
      // The room event goes back to the front of the waiting room events, to dance again in full.
      this.roomEvents.unshift({ id: cutShort.id, item: cutShort.item });
      this.dancingTo = null;
    }
    for (const catId of stopped) {
      const action = this.current[catId];
      const timer = this.timers[catId];
      if (timer !== null) this.options.clock.clearTimeout(timer);
      if (action !== null && action.state !== 'dance') this.queues[catId].unshift(action);
      this.timers[catId] = null;
      this.current[catId] = null;
    }
    for (const catId of stopped) this.options.changed(catId);
    if (cutShort) this.options.roomEventEnded(cutShort);
  }

  /** The game's own moment is over: what was waiting plays again. */
  release(): void {
    this.held = false;
    this.advance();
  }

  /**
   * Starts what can start: a waiting room event once every cat is free,
   * otherwise the next care action of every free cat. Returns the cats that
   * started something.
   */
  private advance(): CatId[] {
    if (this.held) return [];
    const free = CAT_IDS.filter((catId) => this.current[catId] === null);
    const waiting = this.roomEvents[0];
    if (waiting !== undefined) {
      // Free cats wait for the others, so that all four dance together.
      if (free.length < CAT_IDS.length) return [];
      this.roomEvents.shift();
      const startedAt = this.options.clock.now();
      const roomEvent: DancingRoomEvent = { ...waiting, startedAt, endsAt: startedAt + this.options.actionMs };
      this.dancingTo = roomEvent;
      for (const catId of CAT_IDS) this.current[catId] = { state: 'dance', itemId: roomEvent.item.id };
      this.roomEventTimer = this.options.clock.setTimeout(() => {
        this.roomEventTimer = null;
        this.dancingTo = null;
        this.options.roomEventEnded(roomEvent);
        this.finish(CAT_IDS);
      }, this.options.actionMs);
      for (const catId of CAT_IDS) this.options.changed(catId);
      this.options.roomEventStarted(roomEvent);
      return [...CAT_IDS];
    }
    const started = free.filter((catId) => this.queues[catId].length > 0);
    for (const catId of started) {
      this.current[catId] = this.queues[catId].shift() ?? null;
      this.timers[catId] = this.options.clock.setTimeout(() => {
        this.timers[catId] = null;
        this.finish([catId]);
      }, this.options.actionMs);
    }
    for (const catId of started) this.options.changed(catId);
    return started;
  }

  /** Care actions ran their length: each cat goes straight on to what comes next, or back to its game state. */
  private finish(catIds: readonly CatId[]): void {
    for (const catId of catIds) this.current[catId] = null;
    const started = this.advance();
    for (const catId of catIds) if (!started.includes(catId)) this.options.changed(catId);
  }
}
