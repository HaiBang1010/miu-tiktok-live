import { describe, expect, it } from 'vitest';
import { createSceneClock, effectFrame } from '../src/pixi/scene-time.js';
import type { RoomEffectView } from '../src/presenter.js';

const fishRain: RoomEffectView = { id: 1, kind: 'fishRain', startedAt: 10_000, endsAt: 14_000, pictures: [] };

describe('effectFrame', () => {
  it('shows nothing without an effect', () => {
    expect(effectFrame(null, 12_000, 400)).toBeNull();
  });

  it('fades in from the start, plays at full strength, and fades out before the end', () => {
    expect(effectFrame(fishRain, 10_000, 400)).toEqual({ elapsedMs: 0, alpha: 0 });
    expect(effectFrame(fishRain, 10_200, 400)).toEqual({ elapsedMs: 200, alpha: 0.5 });
    expect(effectFrame(fishRain, 12_000, 400)).toEqual({ elapsedMs: 2_000, alpha: 1 });
    expect(effectFrame(fishRain, 13_900, 400)).toEqual({ elapsedMs: 3_900, alpha: 0.25 });
  });

  it('shows nothing from the end on, nor before the start', () => {
    expect(effectFrame(fishRain, 14_000, 400)).toBeNull();
    expect(effectFrame(fishRain, 20_000, 400)).toBeNull();
    expect(effectFrame(fishRain, 9_999, 400)).toBeNull();
  });

  it('plays at full strength at once with no fade', () => {
    expect(effectFrame(fishRain, 10_000, 0)).toEqual({ elapsedMs: 0, alpha: 1 });
  });
});

describe('createSceneClock', () => {
  function clockAt(frame: { now: number }) {
    return createSceneClock(() => frame.now);
  }

  it("runs on the presenter's time, moving on with the frame clock between updates", () => {
    const frame = { now: 500 };
    const clock = clockAt(frame);
    clock.sync(10_000);
    expect(clock.now()).toBe(10_000);
    frame.now = 616;
    expect(clock.now()).toBe(10_116);
    clock.sync(10_250);
    expect(clock.now()).toBe(10_250);
  });

  it('never goes back, so an effect that has ended cannot start over', () => {
    const frame = { now: 0 };
    const clock = clockAt(frame);
    clock.sync(13_990);
    frame.now = 20;
    expect(clock.now()).toBe(14_010);
    // An update computed a moment earlier arrives late.
    clock.sync(13_995);
    expect(clock.now()).toBe(14_010);
    frame.now = 30;
    expect(clock.now()).toBe(14_010);
    frame.now = 40;
    expect(clock.now()).toBe(14_015);
  });
});
