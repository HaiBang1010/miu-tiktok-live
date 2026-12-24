import { Assets, Container, Graphics, Sprite, type Application, type Texture } from 'pixi.js';
import type { RoomEffectView } from '../presenter';
import type { PixiScene } from './pixi-layer';

/** The whole effect fades in at its start and out at its end over this long. */
const FADE_MS = 400;

/** Pictures in the fish rain and the buffet: how many, how big and how fast (stage pixels). */
const PARTICLES = 26;
const PARTICLE_SIZE = { min: 90, max: 150 };
const PARTICLE_SPEED = { min: 260, max: 460 };
/** Particles enter one after another over this long, so the effect builds up. */
const PARTICLE_STAGGER_MS = 1600;

/**
 * Disco: soft beams sweeping slowly from the top, their colours drifting.
 * Nothing blinks: each beam keeps its brightness and only turns and changes hue,
 * one full sweep every `DISCO_SWEEP_SECONDS` (far below the 3 flashes per second
 * that is the safe limit for viewers sensitive to flashing light).
 */
const DISCO_BEAMS = 5;
const DISCO_SWEEP_SECONDS = 6;
const DISCO_HUE_SECONDS = 9;
const DISCO_SWING_RADIANS = 0.45;
const DISCO_BEAM_LENGTH = 2300;
/** Each beam is a few nested cones, faint at the edge, for a soft look without a blur filter. */
const DISCO_BEAM_LAYERS = [
  { halfWidth: 0.2, alpha: 0.07 },
  { halfWidth: 0.13, alpha: 0.08 },
  { halfWidth: 0.07, alpha: 0.1 },
];

/** A repeatable pseudo-random number in [0, 1) for particle `i`, value `k`: the same effect looks the same. */
function random(i: number, k: number): number {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43_758.5453;
  return x - Math.floor(x);
}

const between = ({ min, max }: { min: number; max: number }, t: number) => min + (max - min) * t;

/** One running effect: its display objects and how to move them at a time since its start. */
interface Running {
  view: RoomEffectView;
  container: Container;
  animate: (elapsedMs: number) => void;
}

/**
 * Draws the room-event effect the presenter gives it on the full stage, behind
 * every panel and cat tile: fish falling (`fishRain`), confetti and food rising
 * (`buffet`), soft disco beams sweeping (`disco`). It follows the effect's own
 * start and end times, so a stage that connects mid-dance joins in step. A
 * picture that fails to load draws nothing.
 */
export function createEffectsScene(app: Application, size: { width: number; height: number }): PixiScene<RoomEffectView | null> {
  let running: Running | null = null;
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
      current.animate = discoBeams(container, size);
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
      current.animate = particles(container, size, textures, view.kind === 'fishRain' ? 'fall' : 'rise');
    });
  };

  const tick = () => {
    if (!running) return;
    const now = Date.now();
    const { startedAt, endsAt } = running.view;
    if (now >= endsAt) {
      stop();
      return;
    }
    running.container.alpha = Math.max(0, Math.min(1, (now - startedAt) / FADE_MS, (endsAt - now) / FADE_MS));
    running.animate(now - startedAt);
  };
  app.ticker.add(tick);

  return {
    update(view) {
      // The same room event keeps running; one started over after a cut gets a fresh start.
      if (view?.id === running?.view.id && view?.startedAt === running?.view.startedAt) return;
      stop();
      if (view) start(view);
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
): (elapsedMs: number) => void {
  const items = Array.from({ length: PARTICLES }, (_, i) => {
    const texture = textures[i % textures.length] as Texture;
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    const side = between(PARTICLE_SIZE, random(i, 1));
    sprite.scale.set(side / Math.max(texture.width, texture.height, 1));
    sprite.visible = false;
    container.addChild(sprite);
    return {
      sprite,
      side,
      // Spread across the width in lanes, jittered, so they never bunch up.
      x: ((i + random(i, 2)) / PARTICLES) * width,
      speed: between(PARTICLE_SPEED, random(i, 3)),
      delayMs: random(i, 4) * PARTICLE_STAGGER_MS,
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

/** Soft beams of light from points along the top edge, sweeping slowly with drifting colours. */
function discoBeams(container: Container, { width }: { width: number; height: number }): (elapsedMs: number) => void {
  const beams = Array.from({ length: DISCO_BEAMS }, (_, i) => {
    const beam = new Graphics();
    for (const { halfWidth, alpha } of DISCO_BEAM_LAYERS) {
      // A cone pointing down from its origin, drawn white and tinted each frame.
      beam
        .moveTo(0, 0)
        .lineTo(-DISCO_BEAM_LENGTH * halfWidth, DISCO_BEAM_LENGTH)
        .lineTo(DISCO_BEAM_LENGTH * halfWidth, DISCO_BEAM_LENGTH)
        .closePath()
        .fill({ color: 0xffffff, alpha });
    }
    beam.blendMode = 'add';
    beam.position.set(((i + 0.5) / DISCO_BEAMS) * width, -40);
    container.addChild(beam);
    return { beam, phase: i / DISCO_BEAMS, hueOffset: i / DISCO_BEAMS };
  });
  return (elapsedMs) => {
    const seconds = elapsedMs / 1000;
    for (const { beam, phase, hueOffset } of beams) {
      beam.rotation = Math.sin(2 * Math.PI * (seconds / DISCO_SWEEP_SECONDS + phase)) * DISCO_SWING_RADIANS;
      beam.tint = hueColor((seconds / DISCO_HUE_SECONDS + hueOffset) % 1);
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
