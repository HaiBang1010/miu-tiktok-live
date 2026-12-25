import { vi } from '@miu/shared/i18n/vi';
import { useState, type CSSProperties } from 'react';
import type { CatTileView, TileBorder } from './presenter';

/** One clip layer; a new layer fades in over the one below, which is dropped once it is covered. */
interface ClipLayer {
  key: number;
  src: string;
  /** State clips loop; the level-up clip plays once. */
  loop: boolean;
}

/**
 * The cat's clip in a muted DOM `<video>`, looping except for the level-up clip. A new clip starts at once
 * and crossfades in over the old one (the fade length lives in the CSS). A clip
 * that fails to load shows a static circle in the team colour with the cat's
 * name instead.
 */
function CatClip({ tile: { cat, clip, levelUp } }: { tile: CatTileView }) {
  const [layers, setLayers] = useState<ClipLayer[]>([{ key: 0, src: clip, loop: !levelUp }]);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());

  // Adjusting state while rendering: the new layer is drawn in the same frame the clip changes.
  const top = layers[layers.length - 1];
  if (top && top.src !== clip) {
    setLayers([top, { key: top.key + 1, src: clip, loop: !levelUp }]);
  }

  const dropCovered = () => setLayers((current) => current.slice(-1));
  const markFailed = (src: string) => setFailed((current) => new Set(current).add(src));

  return (
    <div className="cat-clip" data-cat-clip={cat.id}>
      {layers.map(({ key, src, loop }) => {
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
            loop={loop}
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

/** People icon for the team size; sized and coloured by its text line. */
function MembersIcon() {
  return (
    <svg className="cat-stat-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="8" r="4" />
      <path d="M1 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" />
      <circle cx="17.5" cy="9" r="3" opacity="0.7" />
      <path d="M18.5 14c2.9.4 4.5 2.6 4.5 7h-4.2c0-2.8-.9-5.1-2.6-6.6z" opacity="0.7" />
    </svg>
  );
}

/** Check icon for the team members who answered; sized and coloured by its text line. */
function AnsweredIcon() {
  return (
    <svg className="cat-stat-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 16.2 4.8 12l-2.1 2.1L9 20.4 21.3 8.1l-2.1-2.1z" />
    </svg>
  );
}

/** Class and style that draw the outfit's border: a solid border colour, or a gradient ring (see the CSS). */
function borderStyle(border: TileBorder): { className: string; style: CSSProperties } {
  if (border.kind === 'solid') return { className: '', style: { borderColor: border.color } };
  return {
    className: ' cat-tile-gradient-border',
    style: { '--tile-border': `linear-gradient(135deg, ${border.colors.join(', ')})` } as CSSProperties,
  };
}

/**
 * A cat tile: the cat's clip and its team details. All cat tile rendering lives
 * here. The details column is narrow (about 170px), so every line viewers read is
 * 36px and team size and answered count are an icon and a number, not words.
 */
export function CatTile({ tile }: { tile: CatTileView }) {
  const { cat, members, levelProgress, answered, roundScore, levelUp } = tile;
  const border = borderStyle(tile.border);
  return (
    <div
      className={`cat-tile${levelUp ? ' cat-tile-level-up' : ''}${border.className}`}
      style={border.style}
    >
      <CatClip tile={tile} />
      <div className="cat-details">
        <div className="cat-name">{cat.name}</div>
        <div className="cat-level">{vi.catLevel(cat.level)}</div>
        <div className="cat-exp-bar">
          <div
            className="cat-exp-fill"
            style={{ width: `${levelProgress * 100}%`, background: cat.color }}
          />
        </div>
        <div className="cat-stat" title={vi.members(members)}>
          <MembersIcon />
          {members}
        </div>
        {answered !== null && (
          <div className="cat-stat" title={vi.round.answered(answered)}>
            <AnsweredIcon />
            {answered}
          </div>
        )}
        {roundScore !== null && (
          <div className="cat-stat cat-round-score">{vi.round.teamScore(roundScore)}</div>
        )}
      </div>
    </div>
  );
}
