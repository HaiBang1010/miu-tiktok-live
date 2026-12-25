import type { CatId, StageConfig } from '@miu/shared';
import { Assets, Container, Graphics, Sprite, type Application, type Texture } from 'pixi.js';
import type { PropView } from '../presenter';
import type { PixiScene } from './pixi-layer';
import { propChanges } from './props-plan';

/** A rectangle in the props layer's own pixels. */
export interface LayerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One cat tile for the props layer: where its clip square is, and the prop the presenter shows there. */
export interface PropSlot {
  catId: CatId;
  /** The clip square, measured from the DOM; the prop never draws outside it. */
  square: LayerRect;
  /** Corner radius of the clip square, so the mask matches its rounded corners. */
  radius: number;
  prop: PropView | null;
}

interface SlotState {
  /** Clipped to the clip square. */
  container: Container;
  mask: Graphics;
  square: LayerRect | null;
  /** The item whose picture shows, or is loading; null when none. */
  itemId: string | null;
  sprite: Sprite | null;
  /** `performance.now()` when the sprite appeared, for the pop-in. */
  shownAt: number;
}

/** Eases out: fast at first, settling at 1 without overshooting the corner. */
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * Draws each cat's prop: the item picture, `props.size` square, in the
 * bottom-right corner of the tile's clip square, popping in (from
 * `props.popInFrom` of its size over `props.popInMs`) when it appears and
 * gone at once when the presenter stops showing it, or stops giving the cat. A
 * picture that fails to load draws nothing.
 */
export function createPropsScene(app: Application, config: StageConfig['props']): PixiScene<PropSlot[]> {
  const slots = new Map<CatId, SlotState>();
  const warned = new Set<string>();
  let destroyed = false;

  const slotFor = (catId: CatId): SlotState => {
    const existing = slots.get(catId);
    if (existing) return existing;
    const container = new Container();
    const mask = new Graphics();
    container.addChild(mask);
    container.mask = mask;
    app.stage.addChild(container);
    const state: SlotState = { container, mask, square: null, itemId: null, sprite: null, shownAt: 0 };
    slots.set(catId, state);
    return state;
  };

  const clearSprite = (state: SlotState) => {
    state.sprite?.destroy();
    state.sprite = null;
  };

  const place = (state: SlotState, sprite: Sprite) => {
    const { square } = state;
    if (!square) return;
    sprite.position.set(
      square.x + square.width - config.margin - config.size / 2,
      square.y + square.height - config.margin - config.size / 2,
    );
  };

  /** Scales the sprite to fit `props.size`, times its pop-in so far, fading in over the first half. */
  const popIn = (state: SlotState, sprite: Sprite, now: number) => {
    const side = Math.max(sprite.texture.width, sprite.texture.height, 1);
    const t = config.popInMs > 0 ? Math.min(1, (now - state.shownAt) / config.popInMs) : 1;
    sprite.scale.set((config.size / side) * (config.popInFrom + (1 - config.popInFrom) * easeOut(t)));
    sprite.alpha = Math.min(1, t * 2);
  };

  const show = (state: SlotState, texture: Texture) => {
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    place(state, sprite);
    state.sprite = sprite;
    state.shownAt = performance.now();
    state.container.addChild(sprite);
    popIn(state, sprite, state.shownAt);
  };

  const tick = () => {
    const now = performance.now();
    for (const state of slots.values()) if (state.sprite) popIn(state, state.sprite, now);
  };
  app.ticker.add(tick);

  return {
    update(input) {
      for (const slot of input) {
        const state = slotFor(slot.catId);
        const { square } = slot;
        if (!sameRect(state.square, square)) {
          state.square = square;
          state.mask.clear().roundRect(square.x, square.y, square.width, square.height, slot.radius).fill(0xffffff);
          if (state.sprite) place(state, state.sprite);
        }
      }
      const shown = new Map<CatId, string>();
      for (const [catId, state] of slots) if (state.itemId !== null) shown.set(catId, state.itemId);
      const changes = propChanges(shown, input);
      for (const catId of changes.clear) {
        const state = slots.get(catId);
        if (!state) continue;
        state.itemId = null;
        clearSprite(state);
      }
      for (const { catId, prop } of changes.show) {
        const state = slotFor(catId);
        const { itemId, url } = prop;
        state.itemId = itemId;
        Assets.load<Texture>(url).then(
          (texture) => {
            // The care action may have ended, or another begun, while the picture loaded.
            if (destroyed || state.itemId !== itemId || state.sprite) return;
            show(state, texture);
          },
          (error: unknown) => {
            if (warned.has(url)) return;
            warned.add(url);
            console.warn(`item picture ${url} failed to load; run pnpm studio:placeholders`, error);
          },
        );
      }
    },
    destroy() {
      destroyed = true;
      app.ticker.remove(tick);
      for (const state of slots.values()) state.container.destroy({ children: true });
      slots.clear();
    },
  };
}

function sameRect(a: LayerRect | null, b: LayerRect): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
