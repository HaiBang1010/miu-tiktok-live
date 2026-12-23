import {
  CAT_IDS,
  CHOICE_LETTERS,
  giftRainUnknownDiamonds,
  simulatedGift,
  unknownSimulatedGift,
  type CatId,
  type GiftsConfig,
  type LiveEvent,
  type SimulatedGift,
} from '@miu/shared';
import type { RecordedEvent } from './recording.js';
import type { LiveBridge } from './types.js';

const MAX_JOIN_DELAY_MS = 3000;
/** Share of simulated viewers who answer a question right. */
const CORRECT_SHARE = 0.6;
/** What a simulated viewer comments on a fill-in question when guessing wrong. */
const WRONG_GUESS = 'not sure';
/** Longest gift streak in a gift rain. */
const RAIN_MAX_REPEAT = 3;

/** What the simulation needs to know about the open question to answer it. */
export type SimulatedQuestion =
  | { kind: 'multipleChoice'; answer: string }
  | { kind: 'fillIn'; answer: string };

interface FakeViewer {
  userId: string;
  nickname: string;
}

/**
 * Bridge for development without a live stream. Events come from the admin
 * panel (single injected events, a batch of fake viewers, a gift, or those
 * viewers answering the open question) or from replaying a recording.
 */
export class MockBridge implements LiveBridge {
  readonly mode = 'mock' as const;
  private onEvent: ((event: LiveEvent) => void) | undefined;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private nextViewerId = 1;
  private viewers = 0;
  /** Every fake viewer spawned so far, in spawn order. */
  private readonly fakeViewers: FakeViewer[] = [];

  constructor(private readonly random: () => number = Math.random) {}

  async start(onEvent: (event: LiveEvent) => void): Promise<void> {
    this.onEvent = onEvent;
    onEvent({ type: 'connection', status: 'connected', detail: 'mock' });
  }

  async stop(): Promise<void> {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.onEvent?.({ type: 'connection', status: 'disconnected', detail: 'mock' });
    this.onEvent = undefined;
  }

  inject(event: LiveEvent): void {
    this.onEvent?.(event);
  }

  /** Spawns `count` fake viewers; each enters the room, then comments a random team number. */
  simulateViewers(count: number): void {
    this.viewers += count;
    this.emit({ type: 'viewers', count: this.viewers, ts: Date.now() });

    for (let i = 0; i < count; i++) {
      const n = this.nextViewerId++;
      const userId = `mock-${n}`;
      const nickname = `viewer_${String(n).padStart(3, '0')}`;
      const team = String(this.randomCatId());
      const delay = Math.floor(this.random() * MAX_JOIN_DELAY_MS);
      this.fakeViewers.push({ userId, nickname });

      this.emit({ type: 'roomJoin', userId, nickname, ts: Date.now() });
      this.later(delay, () =>
        this.emit({ type: 'chat', userId, nickname, avatar: '', text: team, ts: Date.now() }),
      );
    }
  }

  /**
   * One finished gift streak from a fake giver: the giver of team `catId`
   * comments the team number first (a no-op once they are in it), so the gift
   * counts for that team; with `catId` null the giver has no team. Givers are
   * fixed per team, so repeated gifts never inflate a team's size. During
   * summary core ignores the team comment, so only a giver who joined earlier
   * still has a team.
   */
  simulateGift(gift: SimulatedGift, repeatCount: number, catId: CatId | null): void {
    const userId = `mock-giver-${catId ?? 'none'}`;
    const nickname = catId === null ? 'giver_no_team' : `giver_team_${catId}`;
    if (catId !== null) {
      this.emit({ type: 'chat', userId, nickname, avatar: '', text: String(catId), ts: Date.now() });
    }
    this.emit({ type: 'gift', userId, nickname, ...gift, repeatCount, streakEnded: true, ts: Date.now() });
  }

  /**
   * "Mưa quà": `count` new fake viewers each enter the room, comment a random
   * team number and send one finished gift streak, all at once. Each gift is
   * one of the configured gifts in `rules` or an unknown gift worth the bottom
   * of a tier band or the room-event threshold, picked at random.
   */
  simulateGiftRain(count: number, rules: GiftsConfig): void {
    const knownGifts = rules.knownGifts.map(simulatedGift);
    const unknownDiamonds = giftRainUnknownDiamonds(rules);
    this.viewers += count;
    this.emit({ type: 'viewers', count: this.viewers, ts: Date.now() });
    for (let i = 0; i < count; i++) {
      const n = this.nextViewerId++;
      const userId = `mock-${n}`;
      const nickname = `viewer_${String(n).padStart(3, '0')}`;
      const team = String(this.randomCatId());
      const gift =
        knownGifts[this.pick(knownGifts.length + 1)] ??
        unknownSimulatedGift(this.pickFrom(unknownDiamonds, rules.roomEventMinDiamonds));
      const repeatCount = 1 + this.pick(RAIN_MAX_REPEAT);
      this.emit({ type: 'roomJoin', userId, nickname, ts: Date.now() });
      this.emit({ type: 'chat', userId, nickname, avatar: '', text: team, ts: Date.now() });
      this.emit({ type: 'gift', userId, nickname, ...gift, repeatCount, streakEnded: true, ts: Date.now() });
    }
  }

  /** A random whole number from 0 to `n - 1`. */
  private pick(n: number): number {
    return Math.floor(this.random() * n);
  }

  /** A random item of `items`; `empty` when there is none. */
  private pickFrom<T>(items: readonly T[], empty: T): T {
    return items[this.pick(items.length)] ?? empty;
  }

  private randomCatId(): CatId {
    return this.pickFrom(CAT_IDS, 1);
  }

  /**
   * Every fake viewer comments one answer to the open question at a random
   * moment within `withinMs`: 60% of them (picked at random) answer right, the
   * rest pick a wrong letter or a wrong guess. A viewer whose team comment has
   * not arrived yet answers without a team, as a real late viewer might.
   */
  simulateAnswers(question: SimulatedQuestion, withinMs: number): void {
    const order = this.shuffled(this.fakeViewers);
    const correctCount = Math.round(order.length * CORRECT_SHARE);
    order.forEach(({ userId, nickname }, i) => {
      const text = i < correctCount ? question.answer : this.wrongAnswer(question);
      const delay = Math.floor(this.random() * withinMs);
      this.later(delay, () =>
        this.emit({ type: 'chat', userId, nickname, avatar: '', text, ts: Date.now() }),
      );
    });
  }

  /**
   * Replays a recording through the normal event path, keeping the recorded
   * spacing between events, `speed` times faster. Each event is stamped with
   * the time it is replayed. Recorded connection events are skipped: they
   * describe the original connection, not this one. `stop()` ends the replay.
   */
  replay(entries: readonly RecordedEvent[], speed: number): void {
    const playable = entries.filter((entry) => entry.event.type !== 'connection');
    const first = playable[0];
    if (!first) return;
    const startedAt = Date.now();
    const dueAt = (entry: RecordedEvent) => startedAt + (entry.at - first.at) / speed;

    let next = 0;
    const playDue = () => {
      while (next < playable.length && dueAt(playable[next] as RecordedEvent) <= Date.now()) {
        this.emit(restamped((playable[next] as RecordedEvent).event, Date.now()));
        next++;
      }
      const upcoming = playable[next];
      if (upcoming) this.later(Math.max(0, dueAt(upcoming) - Date.now()), playDue);
    };
    playDue();
  }

  private wrongAnswer(question: SimulatedQuestion): string {
    if (question.kind === 'fillIn') return WRONG_GUESS;
    const wrong = CHOICE_LETTERS.filter((letter) => letter !== question.answer);
    return wrong[Math.floor(this.random() * wrong.length)] ?? 'A';
  }

  private shuffled<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    }
    return copy;
  }

  private emit(event: LiveEvent): void {
    this.onEvent?.(event);
  }

  private later(ms: number, fn: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms);
    this.timers.add(timer);
  }
}

function restamped(event: LiveEvent, ts: number): LiveEvent {
  return 'ts' in event ? { ...event, ts } : event;
}
