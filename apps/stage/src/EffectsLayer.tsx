import { useEffect } from 'react';
import { stageConfig } from './config';
import { usePixiLayer } from './pixi/pixi-layer';
import { createEffectsScene } from './pixi/effects-scene';
import type { RoomEffectView } from './presenter';

/**
 * The effects layer: a transparent Pixi canvas over the whole stage, just above
 * its background and behind every panel and cat tile, that plays the presenter's
 * room-event effect. With `?transparent=1` it still draws, over transparency.
 */
export function EffectsLayer({
  effect,
  width,
  height,
}: {
  effect: RoomEffectView | null;
  width: number;
  height: number;
}) {
  const { host, update } = usePixiLayer<RoomEffectView | null>(
    width,
    height,
    (app) => createEffectsScene(app, { width, height }, stageConfig.effects),
    null,
  );

  useEffect(() => update(effect), [effect, update]);

  return <div ref={host} className="pixi-layer" />;
}
