import type { CatView, LiveEvent, TeamView } from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { useEffect, useState } from 'react';
import { useStage } from './store';

const STAGE_WIDTH = 1080;
const STAGE_HEIGHT = 1920;
const showDebug = new URLSearchParams(location.search).has('debug');

/** Scales the fixed 1080×1920 stage to fit the window (LIVE Studio uses exactly 1080×1920). */
function useStageScale(): number {
  const compute = () => Math.min(innerWidth / STAGE_WIDTH, innerHeight / STAGE_HEIGHT);
  const [scale, setScale] = useState(compute);
  useEffect(() => {
    const onResize = () => setScale(compute());
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);
  return scale;
}

function CatTile({ cat, team }: { cat: CatView; team: TeamView | undefined }) {
  return (
    <div className="cat-tile" style={{ borderColor: cat.color }}>
      {/* Placeholder until the cat clips exist (week 3). */}
      <div className="cat-placeholder" style={{ background: cat.color }}>
        <span>{cat.id}</span>
      </div>
      <div className="cat-name">{cat.name}</div>
      <div className="cat-members">{vi.members(team?.members ?? 0)}</div>
    </div>
  );
}

function describe(event: LiveEvent): string {
  switch (event.type) {
    case 'chat':
      return `${event.nickname}: ${event.text}`;
    case 'gift':
      return `${event.nickname} gift ${event.giftName} x${event.repeatCount}`;
    case 'like':
      return `${event.userId} like x${event.count}`;
    case 'follow':
    case 'roomJoin':
      return `${event.nickname} ${event.type}`;
    case 'viewers':
      return `viewers ${event.count}`;
    case 'connection':
      return `bridge ${event.status}`;
  }
}

export function App() {
  const scale = useStageScale();
  const { snapshot, toasts, debug, socket } = useStage();

  return (
    <div
      className="stage"
      style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT, transform: `scale(${scale})` }}
    >
      <header className="stage-header">
        <div className="join-hint">{vi.joinHint}</div>
        <div className="ai-label">{vi.aiLabel}</div>
      </header>

      {snapshot && (
        <section className="cat-grid">
          {snapshot.cats.map((cat) => (
            <CatTile
              key={cat.id}
              cat={cat}
              team={snapshot.teams.find((t) => t.catId === cat.id)}
            />
          ))}
        </section>
      )}

      <section className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.text}
          </div>
        ))}
      </section>

      {showDebug && (
        <aside className="debug">
          <div>
            socket: {socket} · bridge: {snapshot?.bridge.mode}/{snapshot?.bridge.status} ·
            viewers: {snapshot?.viewers ?? 0}
          </div>
          {debug.map((e, i) => (
            <div key={i}>{describe(e)}</div>
          ))}
        </aside>
      )}
    </div>
  );
}
