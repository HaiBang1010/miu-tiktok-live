export type TimerHandle = ReturnType<typeof setTimeout>;

/** Time source and timers, injected so game timing can be driven in tests. */
export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

/**
 * Real time. Looks up the globals on every call (instead of binding them once),
 * so Vitest fake timers installed after construction still take effect.
 */
export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};
