import type { RoomEffectView } from '../presenter';

/** How a room-event effect looks at one moment: time since its start, and its strength 0–1. */
export interface EffectFrame {
  elapsedMs: number;
  alpha: number;
}

/**
 * The frame of `effect` at `now`: fading in over `fadeMs` from its start and
 * out over `fadeMs` before its end; null when there is no effect or `now` is
 * outside its start (inclusive) to end (exclusive).
 */
export function effectFrame(effect: RoomEffectView | null, now: number, fadeMs: number): EffectFrame | null {
  if (!effect || now < effect.startedAt || now >= effect.endsAt) return null;
  const elapsedMs = now - effect.startedAt;
  const alpha = fadeMs > 0 ? Math.min(1, elapsedMs / fadeMs, (effect.endsAt - now) / fadeMs) : 1;
  return { elapsedMs, alpha };
}

/**
 * The time a Pixi scene draws at: the presenter's time from its latest update
 * (`sync`), moved on smoothly with the frame clock until the next. It never goes
 * back, so an update computed a moment before one already drawn cannot bring
 * back an effect that has ended.
 */
export function createSceneClock(frameNow: () => number = () => performance.now()) {
  let base = { now: 0, at: frameNow() };
  let last = Number.NEGATIVE_INFINITY;
  return {
    /** The presenter drew its view at `now`. */
    sync(now: number): void {
      base = { now, at: frameNow() };
    },
    now(): number {
      last = Math.max(last, base.now + (frameNow() - base.at));
      return last;
    },
  };
}
