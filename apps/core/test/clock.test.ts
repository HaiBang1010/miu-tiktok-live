import { afterEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/clock.js';

describe('systemClock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('follows Vitest fake timers, so engine tests can drive time', () => {
    vi.useFakeTimers({ now: 1_000 });
    const fired: number[] = [];

    systemClock.setTimeout(() => fired.push(systemClock.now()), 500);
    const cancelled = systemClock.setTimeout(() => fired.push(-1), 700);
    systemClock.clearTimeout(cancelled);

    vi.advanceTimersByTime(499);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(fired).toEqual([1_500]);
    expect(systemClock.now()).toBe(2_499);
  });
});
