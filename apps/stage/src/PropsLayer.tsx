import { isCatId, type CatId } from '@miu/shared';
import { useLayoutEffect, type RefObject } from 'react';
import { stageConfig } from './config';
import { usePixiLayer } from './pixi/pixi-layer';
import { createPropsScene, type PropSlot } from './pixi/props-scene';
import type { CatTileView } from './presenter';

/**
 * Where each cat's clip square sits inside the cat grid, in stage pixels (the
 * stage's CSS scale taken out), read from the clips CatTile draws.
 */
function measureSquares(grid: HTMLElement): Map<CatId, Omit<PropSlot, 'catId' | 'prop'>> {
  const gridRect = grid.getBoundingClientRect();
  const scale = grid.offsetWidth > 0 ? gridRect.width / grid.offsetWidth : 1;
  const squares = new Map<CatId, Omit<PropSlot, 'catId' | 'prop'>>();
  for (const clip of grid.querySelectorAll<HTMLElement>('[data-cat-clip]')) {
    const catId = Number(clip.dataset.catClip);
    if (!isCatId(catId)) continue;
    const rect = clip.getBoundingClientRect();
    squares.set(catId, {
      square: {
        x: Math.round((rect.left - gridRect.left) / scale),
        y: Math.round((rect.top - gridRect.top) / scale),
        width: Math.round(rect.width / scale),
        height: Math.round(rect.height / scale),
      },
      radius: Number.parseFloat(getComputedStyle(clip).borderTopLeftRadius) || 0,
    });
  }
  return squares;
}

/**
 * The props layer: a transparent Pixi canvas over the cat grid that draws each
 * tile's prop (the presenter's `prop`) inside the tile's clip square, never over
 * its details. Cat clips stay DOM videos underneath.
 */
export function PropsLayer({
  grid,
  tiles,
  width,
  height,
}: {
  grid: RefObject<HTMLDivElement | null>;
  tiles: CatTileView[];
  width: number;
  height: number;
}) {
  const { host, update } = usePixiLayer<PropSlot[]>(
    width,
    height,
    (app) => createPropsScene(app, stageConfig.props),
    [],
  );

  // After the tiles are laid out: measure their clip squares and hand the props to the scene.
  useLayoutEffect(() => {
    if (!grid.current) return;
    const squares = measureSquares(grid.current);
    update(
      tiles.flatMap((tile) => {
        const square = squares.get(tile.cat.id);
        return square ? [{ catId: tile.cat.id, ...square, prop: tile.prop }] : [];
      }),
    );
  }, [grid, tiles, update]);

  return <div ref={host} className="pixi-layer" />;
}
