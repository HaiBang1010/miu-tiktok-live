import type { LiveEvent } from '@miu/shared';
import type { LiveBridge } from './types.js';

const MAX_JOIN_DELAY_MS = 3000;

/**
 * Bridge for development without a live stream. Events come only from the
 * admin panel: single injected events or a batch of fake viewers.
 */
export class MockBridge implements LiveBridge {
  readonly mode = 'mock' as const;
  private onEvent: ((event: LiveEvent) => void) | undefined;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private nextViewerId = 1;
  private viewers = 0;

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
      const team = String(1 + Math.floor(this.random() * 4));
      const delay = Math.floor(this.random() * MAX_JOIN_DELAY_MS);

      this.emit({ type: 'roomJoin', userId, nickname, ts: Date.now() });
      this.later(delay, () =>
        this.emit({ type: 'chat', userId, nickname, avatar: '', text: team, ts: Date.now() }),
      );
    }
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
