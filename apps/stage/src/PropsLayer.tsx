import { isCatId, type CatId } from '@miu/shared';
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { stageConfig } from './config';
import { usePixiLayer } from './pixi/pixi-layer';
import { createPropsScene, type PropSlot } from './pixi/props-scene';
import type { CatTileView } from './presenter';

type Squares = Map<CatId, Omit<PropSlot, 'catId' | 'prop'>>;

/**
 * Where each cat's clip square sits inside the cat grid, in stage pixels (the
 * stage's CSS scale taken out), read from the clips CatTile draws.
 */
function measureSquares(grid: HTMLElement): Squares {
  const gridRect = grid.getBoundingClientRect();
  const scale = grid.offsetWidth > 0 ? gridRect.width / grid.offsetWidth : 1;
  const squares: Squares = new Map();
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
  const [squares, setSquares] = useState<Squares>(() => new Map());

  // Measure the clip squares once the tiles are laid out, again only if the
  // cats shown change or the grid is resized (the stage itself is a fixed size).
  const catIds = tiles.map((tile) => tile.cat.id).join(',');
  useLayoutEffect(() => {
    const element = grid.current;
    if (!element) return;
    const measure = () => setSquares(measureSquares(element));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [grid, catIds]);

  // Every presenter tick: hand the props to the scene, at the measured squares.
  useEffect(() => {
    update(
      tiles.flatMap((tile) => {
        const square = squares.get(tile.cat.id);
        return square ? [{ catId: tile.cat.id, ...square, prop: tile.prop }] : [];
      }),
    );
  }, [squares, tiles, update]);

  return <div ref={host} className="pixi-layer" />;
}
