import {
  CHOICE_LETTERS,
  ROUND_STATES,
  type CatView,
  type LiveEvent,
  type RoundView,
  type TeamView,
} from '@miu/shared';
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

const MAX_CORRECT_NAMES = 5;

function useSecondsLeft(endsAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** Question, countdown, answered counts and, after the answer window, the result. */
function RoundPanel({ round, cats }: { round: RoundView; cats: CatView[] }) {
  const secondsLeft = useSecondsLeft(round.endsAt);
  const { result } = round;
  const names = result?.correctPlayers.map((p) => p.nickname) ?? [];

  return (
    <section className="round-panel">
      <div className="round-head">
        <span className="round-title">{vi.round.title(round.number)}</span>
        {!result && <span className="round-countdown">{secondsLeft}</span>}
      </div>
      <div className={`round-prompt${round.choices ? '' : ' fill-in'}`}>{round.prompt}</div>
      {round.choices && (
        <ol className="round-choices">
          {round.choices.map((choice, i) => {
            const letter = CHOICE_LETTERS[i] ?? '?';
            const state = !result ? '' : letter === result.answer ? 'correct' : 'wrong';
            return (
              <li key={letter} className={`round-choice ${state}`}>
                <b>{letter}</b> {choice}
              </li>
            );
          })}
        </ol>
      )}
      <div className="round-answered">
        {cats.map((cat) => (
          <span key={cat.id} style={{ background: cat.color }}>
            {vi.round.answered(round.answeredByTeam[cat.id])}
          </span>
        ))}
      </div>
      <div className="round-footer">
        {!result
          ? round.guessLimit === null
            ? vi.round.answerHint
            : vi.round.fillInHint(round.guessLimit)
          : names.length === 0
            ? `${vi.round.correctAnswer(result.answer)} · ${vi.round.nobodyCorrect}`
            : `${vi.round.correctAnswer(result.answer)} · ${vi.round.correctPlayers(
                names.slice(0, MAX_CORRECT_NAMES),
                Math.max(0, names.length - MAX_CORRECT_NAMES),
              )}`}
      </div>
    </section>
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
  const round =
    snapshot?.round && ROUND_STATES.includes(snapshot.session.state) ? snapshot.round : null;

  return (
    <div
      className="stage"
      style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT, transform: `scale(${scale})` }}
    >
      <header className="stage-header">
        <div className="join-hint">
          {snapshot?.session.state === 'lobby' ? vi.session.lobby : vi.joinHint}
        </div>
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

      {snapshot && round && <RoundPanel key={round.roundId} round={round} cats={snapshot.cats} />}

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
