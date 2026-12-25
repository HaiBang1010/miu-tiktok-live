import { useEffect } from 'react';
import { stageConfig } from './config';
import { usePixiLayer } from './pixi/pixi-layer';
import { createEffectsScene, type EffectsInput } from './pixi/effects-scene';
import type { RoomEffectView } from './presenter';

/**
 * The effects layer: a transparent Pixi canvas over the whole stage, just above
 * its background and behind every panel and cat tile, that plays the presenter's
 * room-event effect on the presenter's time (`at`, when the view was presented).
 * With `?transparent=1` it still draws, over transparency.
 */
export function EffectsLayer({
  effect,
  at,
  width,
  height,
}: {
  effect: RoomEffectView | null;
  at: number;
  width: number;
  height: number;
}) {
  const { host, update } = usePixiLayer<EffectsInput>(
    width,
    height,
    (app) => createEffectsScene(app, { width, height }, stageConfig.effects),
    { effect: null, now: at },
  );

  useEffect(() => update({ effect, now: at }), [effect, at, update]);

  return <div ref={host} className="pixi-layer" />;
}
