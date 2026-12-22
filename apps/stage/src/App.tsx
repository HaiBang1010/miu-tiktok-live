import {
  CHOICE_LETTERS,
  type CatView,
  type LeaderboardView,
  type LiveEvent,
  type RoundView,
  type SessionResultView,
} from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { useEffect, useState } from 'react';
import { catName } from './cats';
import type { CatTileView, ContentZone, SessionZone } from './presenter';
import { presenter, useStage } from './store';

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

function CatTile({ tile: { cat, members, play } }: { tile: CatTileView }) {
  return (
    <div className={`cat-tile cat-play-${play}`} style={{ borderColor: cat.color }}>
      {/* Placeholder until the cat clips exist (week 3). */}
      <div className="cat-placeholder" style={{ background: cat.color }}>
        <span>{cat.id}</span>
      </div>
      <div className="cat-name">{cat.name}</div>
      <div className="cat-level">{vi.catLevel(cat.level)}</div>
      <div className="cat-members">{vi.members(members)}</div>
    </div>
  );
}

const MAX_CORRECT_NAMES = 5;

/** Question, countdown, answered counts and, after the answer window, the result. */
function RoundPanel({
  round,
  secondsLeft,
  cats,
  paused,
}: {
  round: RoundView;
  /** Null once the answer window has closed. */
  secondsLeft: number | null;
  cats: CatView[];
  paused: boolean;
}) {
  const { result } = round;
  const names = result?.correctPlayers.map((p) => p.nickname) ?? [];

  return (
    <section className="round-panel">
      <div className="round-head">
        <span className="round-title">{vi.round.title(round.number)}</span>
        {!result && (
          <span className="round-countdown">{paused ? vi.session.paused : secondsLeft}</span>
        )}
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
          <span
            key={cat.id}
            className={result?.winnerCatId === cat.id ? 'round-winner' : ''}
            style={{ background: cat.color }}
          >
            {result
              ? vi.round.teamScore(result.teamScores[cat.id])
              : vi.round.answered(round.answeredByTeam[cat.id])}
            {result?.comebackCatIds.includes(cat.id) && (
              <small className="round-comeback">{vi.round.comeback}</small>
            )}
          </span>
        ))}
      </div>
      {result && (
        <div className="round-result-winner">
          {result.winnerCatId === null
            ? vi.round.noWinner
            : vi.round.winner(catName(cats, result.winnerCatId))}
        </div>
      )}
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

/** Team session scores and the session's top players, shown during intermission and summary. */
function LeaderboardPanel({
  leaderboard,
  cats,
  title = vi.leaderboard.title,
  headline,
}: {
  leaderboard: LeaderboardView;
  cats: CatView[];
  title?: string;
  headline?: string;
}) {
  return (
    <section className="leaderboard">
      <div className="leaderboard-title">{title}</div>
      {headline && <div className="round-result-winner">{headline}</div>}
      <ol className="leaderboard-teams">
        {leaderboard.teams.map((team) => {
          const cat = cats.find((c) => c.id === team.catId);
          return (
            <li key={team.catId} style={{ borderColor: cat?.color }}>
              <span>{catName(cats, team.catId)}</span>
              <b>{vi.leaderboard.teamScore(team.sessionScore)}</b>
            </li>
          );
        })}
      </ol>
      {leaderboard.players.length > 0 && (
        <>
          <div className="leaderboard-subtitle">{vi.leaderboard.playersTitle}</div>
          <ol className="leaderboard-players">
            {leaderboard.players.map((player) => (
              <li key={player.userId}>
                <span
                  className="leaderboard-dot"
                  style={{ background: cats.find((c) => c.id === player.catId)?.color }}
                />
                <span>{player.nickname}</span>
                <b>{vi.leaderboard.playerPoints(player.points)}</b>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

/** The session result after the host pressed End. */
function SummaryPanel({ result, cats }: { result: SessionResultView; cats: CatView[] }) {
  const names = result.winnerCatIds.map((id) => catName(cats, id));
  return (
    <LeaderboardPanel
      leaderboard={result}
      cats={cats}
      title={vi.session.summaryTitle}
      headline={names.length === 0 ? vi.session.noWinner : vi.session.winners(names)}
    />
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
    case 'streamEnd':
      return 'stream ended';
  }
}

/** The content zone for a session state; `paused` marks the round countdown as paused. */
function SessionContent({
  zone,
  cats,
  paused,
}: {
  zone: SessionZone;
  cats: CatView[];
  paused: boolean;
}) {
  switch (zone.mode) {
    case 'question':
    case 'result':
      return (
        <RoundPanel
          key={zone.round.roundId}
          round={zone.round}
          secondsLeft={zone.mode === 'question' ? zone.secondsLeft : null}
          cats={cats}
          paused={paused}
        />
      );
    case 'leaderboard':
      return <LeaderboardPanel leaderboard={zone.leaderboard} cats={cats} />;
    case 'summary':
      return <SummaryPanel result={zone.result} cats={cats} />;
    case 'joining':
    case 'blank':
      return null;
  }
}

function Content({ zone, cats }: { zone: ContentZone; cats: CatView[] }) {
  return zone.mode === 'paused' ? (
    <SessionContent zone={zone.behind} cats={cats} paused />
  ) : (
    <SessionContent zone={zone} cats={cats} paused={false} />
  );
}

export function App() {
  const scale = useStageScale();
  const { presenter: state, now, socket } = useStage();
  const view = presenter.present(state, now);
  const cats = view.catTiles.map((tile) => tile.cat);

  return (
    <div
      className="stage"
      style={{ width: STAGE_WIDTH, height: STAGE_HEIGHT, transform: `scale(${scale})` }}
    >
      <header className="stage-header">
        <div className="join-hint">{view.header.lobby ? vi.session.lobby : vi.joinHint}</div>
        <div className="ai-label">{vi.aiLabel}</div>
      </header>

      {view.catTiles.length > 0 && (
        <section className="cat-grid">
          {view.catTiles.map((tile) => (
            <CatTile key={tile.cat.id} tile={tile} />
          ))}
        </section>
      )}

      <Content zone={view.contentZone} cats={cats} />

      <section className="toasts">
        {view.toasts.visible.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            {t.text}
          </div>
        ))}
      </section>

      {showDebug && (
        <aside className="debug">
          <div>
            socket: {socket} · bridge: {view.debug.bridge?.mode}/{view.debug.bridge?.status} ·
            viewers: {view.debug.viewers}
          </div>
          {view.debug.events.map((e, i) => (
            <div key={i}>{describe(e)}</div>
          ))}
        </aside>
      )}
    </div>
  );
}
