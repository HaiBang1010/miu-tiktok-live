import { vi } from '@miu/shared/i18n/vi';
import { useState } from 'react';
import type { CatTileView } from './presenter';

/** One clip layer; a new layer fades in over the one below, which is dropped once it is covered. */
interface ClipLayer {
  key: number;
  src: string;
}

/**
 * The cat's clip in a muted, looping DOM `<video>`. A new clip starts at once
 * and crossfades in over the old one (the fade length lives in the CSS). A clip
 * that fails to load shows a static circle in the team colour with the cat's
 * name instead.
 */
function CatClip({ tile: { cat, clip } }: { tile: CatTileView }) {
  const [layers, setLayers] = useState<ClipLayer[]>([{ key: 0, src: clip }]);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());

  // Adjusting state while rendering: the new layer is drawn in the same frame the clip changes.
  const top = layers[layers.length - 1];
  if (top && top.src !== clip) {
    setLayers([top, { key: top.key + 1, src: clip }]);
  }

  const dropCovered = () => setLayers((current) => current.slice(-1));
  const markFailed = (src: string) => setFailed((current) => new Set(current).add(src));

  return (
    <div className="cat-clip">
      {layers.map(({ key, src }) => {
        const className = key === 0 ? 'cat-clip-layer' : 'cat-clip-layer cat-clip-fade-in';
        return failed.has(src) ? (
          <div
            key={key}
            className={`${className} cat-fallback`}
            style={{ background: cat.color }}
            onAnimationEnd={dropCovered}
          >
            <span>{cat.name}</span>
          </div>
        ) : (
          <video
            key={key}
            className={className}
            src={src}
            muted
            loop
            autoPlay
            playsInline
            onAnimationEnd={dropCovered}
            onError={() => markFailed(src)}
          />
        );
      })}
    </div>
  );
}

/** A cat tile: the cat's clip and its team details. All cat tile rendering lives here. */
export function CatTile({ tile }: { tile: CatTileView }) {
  const { cat, members } = tile;
  return (
    <div className="cat-tile" style={{ borderColor: cat.color }}>
      <CatClip tile={tile} />
      <div className="cat-details">
        <div className="cat-name">{cat.name}</div>
        <div className="cat-level">{vi.catLevel(cat.level)}</div>
        <div className="cat-members">{vi.members(members)}</div>
      </div>
    </div>
  );
}
