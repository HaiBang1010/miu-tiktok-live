import { type LiveEvent, type StageRect } from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { stageConfig } from './config';
import { readDevFlags } from './dev-flags';
import { CatTile } from './CatTile';
import { EffectsLayer } from './EffectsLayer';
import { PropsLayer } from './PropsLayer';
import type { ChoiceView, ContentZone, CountdownView, PlayerRowView } from './presenter';
import { useStage } from './store';

const { layout } = stageConfig;
/** Each toast fades in and out within its configured time on screen. */
const toastStyle: CSSProperties = { animationDuration: `${stageConfig.toasts.seconds}s` };
const devFlags = readDevFlags(location.search);

/** Scales the fixed stage (1080×1920) to fit the window (LIVE Studio uses exactly 1080×1920). */
function useStageScale(): number {
  const compute = () =>
    Math.min(innerWidth / layout.stage.width, innerHeight / layout.stage.height);
  const [scale, setScale] = useState(compute);
  useEffect(() => {
    const onResize = () => setScale(compute());
    addEventListener('resize', onResize);
    return () => removeEventListener('resize', onResize);
  }, []);
  return scale;
}

function rectStyle({ x, y, width, height }: StageRect): CSSProperties {
  return { left: x, top: y, width, height };
}

/** One fixed zone of the layout; its content never spills outside it. */
function Zone({ name, rect, children }: { name: string; rect: StageRect; children: ReactNode }) {
  return (
    <section className={`zone zone-${name}`} style={rectStyle(rect)}>
      {children}
    </section>
  );
}

/** `?guides=1`: the parts of the stage TikTok's interface covers, and every zone's outline. */
function Guides() {
  const { stage, safeArea, zones } = layout;
  const covered: StageRect[] = [
    { x: 0, y: 0, width: stage.width, height: safeArea.top },
    { x: 0, y: stage.height - safeArea.bottom, width: stage.width, height: safeArea.bottom },
    { x: 0, y: safeArea.top, width: safeArea.left, height: stage.height - safeArea.top - safeArea.bottom },
    {
      x: stage.width - safeArea.right,
      y: safeArea.top,
      width: safeArea.right,
      height: stage.height - safeArea.top - safeArea.bottom,
    },
  ];
  return (
    <div className="guides">
      {covered.map((rect, i) => (
        <div key={i} className="guide-covered" style={rectStyle(rect)} />
      ))}
      {Object.entries(zones).map(([name, rect]) => (
        <div key={name} className="guide-zone" style={rectStyle(rect)}>
          <span>{name}</span>
        </div>
      ))}
    </div>
  );
}

type ZoneOf<M extends ContentZone['mode']> = Extract<ContentZone, { mode: M }>;

/** Each cat's number (its cat id) and name, so viewers know what to comment. */
function JoiningPanel({ zone }: { zone: ZoneOf<'joining'> }) {
  return (
    <section className="panel joining">
      {zone.lobby && <div className="joining-lobby">{vi.lobbyTitle}</div>}
      <div className="joining-hint">{vi.joinHint}</div>
      <ol className="joining-cats">
        {zone.cats.map((cat) => (
          <li key={cat.id}>
            <b className="joining-number" style={{ background: cat.color }}>
              {cat.id}
            </b>
            <span>{cat.name}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const RING_RADIUS = 52;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** The answer window as a ring that empties from `endsAt`, pulsing in the last seconds. */
function CountdownRing({ countdown }: { countdown: CountdownView }) {
  return (
    <div className={`countdown${countdown.urgent ? ' urgent' : ''}`}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle className="countdown-track" cx="60" cy="60" r={RING_RADIUS} />
        <circle
          className="countdown-ring"
          cx="60"
          cy="60"
          r={RING_RADIUS}
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={RING_LENGTH * (1 - countdown.fraction)}
        />
      </svg>
      <span>{countdown.secondsLeft}</span>
    </div>
  );
}

function Choices({ choices }: { choices: (ChoiceView & { correct?: boolean })[] }) {
  return (
    <ol className="choices">
      {choices.map(({ letter, text, correct }) => (
        <li
          key={letter}
          className={`choice${correct === undefined ? '' : correct ? ' correct' : ' wrong'}`}
        >
          <b>{letter}</b>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}

/** Question, choices A–D or the fill-in hint, and the ring countdown; slides in per round. */
function QuestionPanel({ zone }: { zone: ZoneOf<'question'> }) {
  return (
    <section className="panel question">
      <CountdownRing countdown={zone.countdown} />
      <div className={`prompt prompt-${zone.promptSize}`}>{zone.prompt}</div>
      {zone.choices && <Choices choices={zone.choices} />}
      <div className="hint">
        {zone.guessLimit === null ? vi.round.answerHint : vi.round.fillInHint(zone.guessLimit)}
      </div>
    </section>
  );
}

/** The correct choice in green, the round-winner banner and the fastest correct players. */
function ResultPanel({ zone }: { zone: ZoneOf<'result'> }) {
  const { winner } = zone;
  return (
    <section className="panel result">
      <div className="prompt prompt-compact">{zone.prompt}</div>
      {zone.choices ? (
        <Choices choices={zone.choices} />
      ) : (
        <div className="answer">{vi.round.correctAnswer(zone.answer)}</div>
      )}
      <div
        className={`banner${winner ? '' : ' no-winner'}`}
        style={winner ? { borderColor: winner.color } : undefined}
      >
        {winner ? vi.round.winner(winner.name) : vi.round.noWinner}
      </div>
      {zone.fastest.length > 0 && (
        <div className="player-grid">
          <div className="player-grid-label">
            {vi.round.fastest}
            {zone.moreCorrect > 0 && <span> {vi.round.moreCorrect(zone.moreCorrect)}</span>}
          </div>
          {zone.fastest.map((name, i) => (
            <div key={i} className="chip">
              <span className="name">{name}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PlayerRow({ player, rank }: { player: PlayerRowView; rank: number }) {
  return (
    <li>
      <span className="rank">{rank}</span>
      <span className="dot" style={{ background: player.cat.color }} />
      <span className="name">{player.nickname}</span>
      <b>{vi.leaderboard.points(player.points)}</b>
    </li>
  );
}

/**
 * Team session scores, rounds won and the top players, one per row so long
 * nicknames stay whole; slides in at intermission.
 */
function LeaderboardPanel({ zone }: { zone: ZoneOf<'leaderboard'> }) {
  return (
    <section className="panel leaderboard">
      <ol className="leaderboard-teams">
        {zone.teams.map((team) => (
          <li key={team.cat.id} style={{ borderColor: team.cat.color }}>
            <span className="name">{team.cat.name}</span>
            <b>{vi.leaderboard.points(team.score)}</b>
            <span className="wins">{vi.leaderboard.roundsWon(team.roundsWon)}</span>
          </li>
        ))}
      </ol>
      <ol className="leaderboard-players">
        {zone.players.map((player, i) => (
          <PlayerRow key={player.userId} player={player} rank={i + 1} />
        ))}
      </ol>
    </section>
  );
}

/** Session winner, team scores with the cat EXP earned and level-ups, and the top players. */
function SummaryPanel({ zone }: { zone: ZoneOf<'summary'> }) {
  const names = zone.winners.map((cat) => cat.name);
  return (
    <section className="panel summary">
      <div className={`banner${names.length === 0 ? ' no-winner' : ''}`}>
        {names.length === 0 ? vi.session.noWinner : vi.session.winners(names)}
      </div>
      <ol className="summary-teams">
        {zone.teams.map((team) => (
          <li key={team.cat.id}>
            <span className="dot" style={{ background: team.cat.color }} />
            <span className="name">{team.cat.name}</span>
            <span className="score">{vi.summary.teamScore(team.score)}</span>
            <b className="exp">{vi.summary.expGained(team.expGained)}</b>
            <span className="level-up">{team.levelUp}</span>
          </li>
        ))}
      </ol>
      {zone.players.length > 0 && (
        <div className="player-grid">
          <div className="player-grid-label">{vi.summary.playersTitle}</div>
          {zone.players.map((player) => (
            <div key={player.userId} className="chip team" style={{ borderColor: player.cat.color }}>
              <span className="name">{player.nickname}</span>
              <b>{vi.leaderboard.points(player.points)}</b>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * "Sen chính tuần này": one line per cat, "Miu Cam · Lan · 23 câu đúng" or
 * "Miu Cam · chưa có". A long nickname gives way so the count always shows.
 */
function HeadKeepersPanel({ zone }: { zone: ZoneOf<'headKeepers'> }) {
  const { separator } = vi.headKeeper;
  return (
    <section className="panel head-keepers">
      <div className="head-keepers-title">{vi.headKeeper.title}</div>
      <ol className="head-keepers-lines">
        {zone.lines.map(({ cat, keeper }) => (
          <li key={cat.id} style={{ borderColor: cat.color }}>
            <span className="cat">{cat.name}</span>
            <span className="sep">{separator}</span>
            {keeper ? (
              <>
                <span className="name">{keeper.nickname}</span>
                <span className="sep">{separator}</span>
                <b>{vi.headKeeper.correctAnswers(keeper.correctAnswers)}</b>
              </>
            ) : (
              <span className="none">{vi.headKeeper.none}</span>
            )}
          </li>
        ))}
      </ol>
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
    case 'streamEnd':
      return 'stream ended';
  }
}

function Content({ zone }: { zone: ContentZone }) {
  switch (zone.mode) {
    case 'joining':
      return <JoiningPanel zone={zone} />;
    case 'question':
      // Keyed by round so each new question slides in.
      return <QuestionPanel key={zone.roundId} zone={zone} />;
    case 'result':
      return <ResultPanel key={zone.roundId} zone={zone} />;
    case 'leaderboard':
      return <LeaderboardPanel zone={zone} />;
    case 'summary':
      return <SummaryPanel zone={zone} />;
    case 'headKeepers':
      return <HeadKeepersPanel zone={zone} />;
    case 'paused':
      return <section className="panel paused">{vi.session.paused}</section>;
    case 'blank':
      return null;
  }
}

export function App() {
  const scale = useStageScale();
  const view = useStage((s) => s.view);
  const viewAt = useStage((s) => s.viewAt);
  const socket = useStage((s) => s.socket);
  const { stage, zones, catTileGap, background } = layout;
  const catGrid = useRef<HTMLDivElement>(null);

  return (
    <div
      className="stage"
      style={{
        width: stage.width,
        height: stage.height,
        transform: `scale(${scale})`,
        background: devFlags.transparent
          ? 'transparent'
          : `linear-gradient(${background.angle}deg, ${background.from}, ${background.to})`,
      }}
    >
      {/* First, so every zone (panels, toasts, cat tiles) is drawn over it. */}
      <EffectsLayer effect={view.roomEffect} at={viewAt} width={stage.width} height={stage.height} />

      <Zone name="header" rect={zones.header}>
        <div className="game-name">{vi.gameName}</div>
        {view.header.roundNumber !== null && (
          <div className="round-counter">{vi.round.title(view.header.roundNumber)}</div>
        )}
        <div className="ai-label">{vi.aiLabel}</div>
      </Zone>

      <Zone name="content" rect={zones.content}>
        <Content zone={view.contentZone} />
      </Zone>

      <Zone name="toast-strip" rect={zones.toastStrip}>
        {view.toasts.visible.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} style={toastStyle}>
            {t.text}
          </div>
        ))}
      </Zone>

      <Zone name="cat-grid" rect={zones.catGrid}>
        <div ref={catGrid} className="cat-grid" style={{ gap: catTileGap }}>
          {view.catTiles.map((tile) => (
            <CatTile key={tile.cat.id} tile={tile} />
          ))}
        </div>
        <PropsLayer
          grid={catGrid}
          tiles={view.catTiles}
          width={zones.catGrid.width}
          height={zones.catGrid.height}
        />
      </Zone>

      {devFlags.guides && <Guides />}

      {devFlags.debug && (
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
