import type { StageConfig } from '@miu/shared';
import { Assets, Container, Graphics, Sprite, type Application, type Texture } from 'pixi.js';
import type { RoomEffectView } from '../presenter';
import type { PixiScene } from './pixi-layer';
import { createSceneClock, effectFrame } from './scene-time';

/** A repeatable pseudo-random number in [0, 1) for particle `i`, value `k`: the same effect looks the same. */
function random(i: number, k: number): number {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43_758.5453;
  return x - Math.floor(x);
}

const between = ({ min, max }: { min: number; max: number }, t: number) => min + (max - min) * t;

/** What the effects layer draws: the presenter's room-event effect, and the time the presenter used. */
export interface EffectsInput {
  effect: RoomEffectView | null;
  /** When the presenter computed `effect` (epoch ms); the scene runs on this time, not its own clock. */
  now: number;
}

/** One running effect: its display objects and how to move them at a time since its start. */
interface Running {
  view: RoomEffectView;
  container: Container;
  animate: (elapsedMs: number) => void;
}

type EffectsConfig = StageConfig['effects'];

/**
 * Draws the room-event effect the presenter gives it on the full stage, behind
 * every panel and cat tile: fish falling (`fishRain`), confetti and food rising
 * (`buffet`), soft disco beams sweeping (`disco`), as `config.effects` tunes
 * them. It runs on the presenter's time (moved on smoothly between updates) and
 * follows the effect's own start and end, so a stage that connects mid-dance
 * joins in step and an effect that has ended never starts over. A picture that
 * fails to load draws nothing.
 */
export function createEffectsScene(
  app: Application,
  size: { width: number; height: number },
  config: EffectsConfig,
): PixiScene<EffectsInput> {
  let running: Running | null = null;
  let effect: RoomEffectView | null = null;
  const clock = createSceneClock();
  const warned = new Set<string>();

  const stop = () => {
    running?.container.destroy({ children: true });
    running = null;
  };

  const start = (view: RoomEffectView) => {
    const container = new Container();
    app.stage.addChild(container);
    const current: Running = { view, container, animate: () => {} };
    running = current;
    if (view.kind === 'disco') {
      current.animate = discoBeams(container, size, config.disco);
      return;
    }
    // Load every picture first, then lay the particles out in picture order.
    void Promise.all(
      view.pictures.map((url) =>
        Assets.load<Texture>(url).catch((error: unknown) => {
          if (!warned.has(url)) {
            warned.add(url);
            console.warn(`effect picture ${url} failed to load; run pnpm studio:placeholders`, error);
          }
          return null;
        }),
      ),
    ).then((loaded) => {
      // The effect may have ended, or another begun, while the pictures loaded.
      if (running !== current) return;
      const textures = loaded.filter((texture): texture is Texture => texture !== null);
      if (textures.length === 0) return;
      current.animate = particles(container, size, textures, view.kind === 'fishRain' ? 'fall' : 'rise', config.particles);
    });
  };

  /** Draws the effect as it is at the scene's time: started, moved on, or stopped. */
  const tick = () => {
    const frame = effectFrame(effect, clock.now(), config.fadeMs);
    if (!frame || !effect) {
      stop();
      return;
    }
    // The same room event keeps running; one started over after a cut gets a fresh start.
    if (running?.view.id !== effect.id || running.view.startedAt !== effect.startedAt) {
      stop();
      start(effect);
    }
    if (!running) return;
    running.container.alpha = frame.alpha;
    running.animate(frame.elapsedMs);
  };
  app.ticker.add(tick);

  return {
    update(input) {
      effect = input.effect;
      clock.sync(input.now);
      tick();
    },
    destroy() {
      app.ticker.remove(tick);
      stop();
    },
  };
}

/**
 * Pictures falling from the top (fish rain) or rising from the bottom (buffet),
 * each with its own size, speed, sway and spin, wrapping round until the effect ends.
 */
function particles(
  container: Container,
  { width, height }: { width: number; height: number },
  textures: Texture[],
  direction: 'fall' | 'rise',
  config: EffectsConfig['particles'],
): (elapsedMs: number) => void {
  const { count } = config;
  const items = Array.from({ length: count }, (_, i) => {
    const texture = textures[i % textures.length] as Texture;
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    const side = between(config.size, random(i, 1));
    sprite.scale.set(side / Math.max(texture.width, texture.height, 1));
    sprite.visible = false;
    container.addChild(sprite);
    return {
      sprite,
      side,
      // Spread across the width in lanes, jittered, so they never bunch up.
      x: ((i + random(i, 2)) / count) * width,
      speed: between(config.speed, random(i, 3)),
      delayMs: random(i, 4) * config.staggerMs,
      swayPx: 20 + random(i, 5) * 40,
      swayMs: 1600 + random(i, 6) * 1600,
      spin: (random(i, 7) - 0.5) * 1.6,
    };
  });
  return (elapsedMs) => {
    for (const p of items) {
      const t = elapsedMs - p.delayMs;
      p.sprite.visible = t >= 0;
      if (t < 0) continue;
      const travel = height + p.side * 2;
      const distance = ((t / 1000) * p.speed) % travel;
      const y = direction === 'fall' ? -p.side + distance : height + p.side - distance;
      p.sprite.position.set(p.x + Math.sin((t / p.swayMs) * 2 * Math.PI) * p.swayPx, y);
      p.sprite.rotation = direction === 'fall' ? Math.PI / 2 + Math.sin(t / 700) * 0.3 : (t / 1000) * p.spin;
    }
  };
}

/**
 * Soft beams of light from points along the top edge, sweeping slowly with
 * drifting colours. Nothing blinks: each beam keeps its brightness and only
 * turns and changes hue (config validation keeps the sweep slow).
 */
function discoBeams(
  container: Container,
  { width }: { width: number; height: number },
  config: EffectsConfig['disco'],
): (elapsedMs: number) => void {
  const { beams: count, beamLength: length } = config;
  const beams = Array.from({ length: count }, (_, i) => {
    const beam = new Graphics();
    for (const { halfWidth, alpha } of config.beamLayers) {
      // A cone pointing down from its origin, drawn white and tinted each frame.
      beam
        .moveTo(0, 0)
        .lineTo(-length * halfWidth, length)
        .lineTo(length * halfWidth, length)
        .closePath()
        .fill({ color: 0xffffff, alpha });
    }
    beam.blendMode = 'add';
    beam.position.set(((i + 0.5) / count) * width, -40);
    container.addChild(beam);
    return { beam, phase: i / count, hueOffset: i / count };
  });
  return (elapsedMs) => {
    const seconds = elapsedMs / 1000;
    for (const { beam, phase, hueOffset } of beams) {
      beam.rotation = Math.sin(2 * Math.PI * (seconds / config.sweepSeconds + phase)) * config.swingRadians;
      beam.tint = hueColor((seconds / config.hueSeconds + hueOffset) % 1);
    }
  };
}

/** A bright colour at `hue` (0–1 round the colour wheel). */
function hueColor(hue: number): number {
  const channel = (offset: number) => {
    const k = (offset + hue * 6) % 6;
    return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)) * 0.75));
  };
  return (channel(5) << 16) | (channel(3) << 8) | channel(1);
}
