import {
  canRestartBridge,
  type BridgeView,
  type CatId,
  type ClientMessage,
  type HostCommand,
  type LiveEvent,
  type StageEvent,
} from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { knownGifts } from './gift-config';
import { useAdmin } from './store';

type Send = (message: ClientMessage) => void;

const inputClass =
  'w-full rounded-md bg-slate-800 px-3 py-2 text-sm outline-none ring-1 ring-slate-700 focus:ring-sky-500';
const buttonClass =
  'rounded-md bg-sky-600 px-3 py-2 text-sm font-semibold hover:bg-sky-500 disabled:opacity-40';

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl bg-slate-900 p-4 ring-1 ring-slate-800">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The bridge status in words: connected, channel not live, reconnecting (attempt n), gave up. */
function bridgeStatusText(bridge: BridgeView): string {
  const text = vi.bridgeStatus[bridge.status];
  return bridge.attempt !== undefined && bridge.maxAttempts !== undefined
    ? `${text} (${vi.bridgeStatus.attempt(bridge.attempt, bridge.maxAttempts)})`
    : text;
}

function BridgeStatus({ send }: { send: Send }) {
  const bridge = useAdmin((s) => s.snapshot?.bridge);
  if (!bridge) return <div>Bridge: -</div>;
  const color =
    bridge.status === 'connected'
      ? 'bg-emerald-400'
      : bridge.status === 'error' || bridge.status === 'disconnected'
        ? 'bg-rose-500'
        : 'bg-amber-400';
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${color}`} />
        Bridge ({bridge.mode}): {bridgeStatusText(bridge)}
      </div>
      {bridge.detail && <div className="break-all text-xs text-slate-400">{bridge.detail}</div>}
      {bridge.status === 'error' && (
        <div role="alert" className="rounded-md bg-rose-600/20 p-2 text-rose-100 ring-1 ring-rose-500">
          {vi.bridgeStatus.gaveUp}
        </div>
      )}
      {/* Hidden while the bridge retries on its own, so it cannot get round the attempt cap. */}
      {canRestartBridge(bridge) && (
        <button
          className={buttonClass}
          onClick={() => send({ type: 'host.command', command: { type: 'restartBridge' } })}
        >
          {vi.bridgeStatus.restart}
        </button>
      )}
    </div>
  );
}

function Status({ send }: { send: Send }) {
  const { socket, snapshot } = useAdmin();
  const dot = (ok: boolean) => (ok ? 'bg-emerald-400' : 'bg-rose-500');
  return (
    <Panel title="Status">
      <div className="space-y-2 text-sm">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${dot(socket === 'open')}`} />
          Core socket: {socket}
        </div>
        <BridgeStatus send={send} />
        <div>Viewers: {snapshot?.viewers ?? 0}</div>
      </div>
    </Panel>
  );
}

function Teams() {
  const snapshot = useAdmin((s) => s.snapshot);
  if (!snapshot) return null;
  return (
    <Panel title="Teams">
      <div className="grid grid-cols-2 gap-2">
        {snapshot.cats.map((cat) => (
          <div key={cat.id} className="flex items-center gap-2 rounded-md bg-slate-800 p-2">
            <span className="h-4 w-4 rounded-full" style={{ background: cat.color }} />
            <span className="flex-1 text-sm">
              {cat.id}. {cat.name} <span className="text-slate-400">· Lv {cat.level}</span>
            </span>
            <span className="font-mono text-sm">
              {snapshot.teams.find((t) => t.catId === cat.id)?.members ?? 0}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

/**
 * Shown on startup when core found a session that was never ended: the host
 * resumes it from its last checkpoint or ends it and saves EXP.
 */
function UnfinishedSession({ send }: { send: Send }) {
  const unfinished = useAdmin((s) => s.snapshot?.unfinishedSession);
  if (!unfinished) return null;
  const resolve = (choice: 'resume' | 'end') =>
    send({ type: 'host.command', command: { type: 'resolveUnfinishedSession', choice } });
  return (
    <div role="alertdialog" className="rounded-xl bg-sky-500/15 p-4 ring-2 ring-sky-400">
      <h2 className="text-lg font-bold text-sky-100">{vi.unfinishedSession.title}</h2>
      <p className="mt-1 text-sm text-sky-200">
        {vi.unfinishedSession.detail(unfinished.startedAt, unfinished.rounds)}
      </p>
      <div className="mt-3 flex gap-2">
        <button className={buttonClass} onClick={() => resolve('resume')}>
          {vi.unfinishedSession.resume}
        </button>
        <button
          className="rounded-md bg-rose-600 px-3 py-2 text-sm font-semibold hover:bg-rose-500"
          onClick={() => resolve('end')}
        >
          {vi.unfinishedSession.end}
        </button>
      </div>
    </div>
  );
}

/**
 * The live stream stopped while the session runs: a large banner with End
 * right in it, until the host ends the session (core then clears it).
 */
function StreamEndedBanner({ text, send }: { text: string; send: Send }) {
  return (
    <div
      role="alert"
      className="rounded-xl bg-rose-600/25 p-5 text-rose-50 ring-4 ring-rose-500 animate-pulse"
    >
      <p className="text-2xl font-extrabold leading-tight">{text}</p>
      <button
        className="mt-4 w-full rounded-lg bg-rose-600 px-4 py-3 text-lg font-bold hover:bg-rose-500"
        onClick={() => send({ type: 'host.command', command: { type: 'endSession' } })}
      >
        End
      </button>
    </div>
  );
}

/**
 * Warnings core raised for the host, e.g. an exhausted question bank, a stopped
 * stream or blocked overlay audio. Each text says what to do.
 */
function Warnings({ send }: { send: Send }) {
  const { warnings, dismissWarning } = useAdmin();
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-2">
      {warnings.map((warning) =>
        warning.kind === 'streamEnded' ? (
          <StreamEndedBanner key={warning.kind} text={warning.text} send={send} />
        ) : (
          <div
            key={warning.kind}
            role="alert"
            className="flex items-start gap-3 rounded-xl bg-amber-500/15 p-3 text-sm text-amber-200 ring-1 ring-amber-500/50"
          >
            <span className="flex-1">{warning.text}</span>
            <button
              className="text-xs text-amber-300 hover:text-amber-100"
              onClick={() => dismissWarning(warning.kind)}
            >
              Dismiss
            </button>
          </div>
        ),
      )}
    </div>
  );
}

/** Host controls: these drive the real game and work in every bridge mode. */
function Session({ send }: { send: Send }) {
  const snapshot = useAdmin((s) => s.snapshot);
  if (!snapshot) return null;
  const { session, round, sessionResult } = snapshot;
  const host = (command: HostCommand) => send({ type: 'host.command', command });
  const running = session.state !== 'idle' && session.state !== 'summary';
  const canNext =
    !session.paused && (session.state === 'lobby' || session.state === 'intermission');

  return (
    <Panel title="Session">
      <div className="mb-3 space-y-1 text-sm">
        <div>
          State: <span className="font-mono text-sky-300">{session.state}</span>
          {session.paused && <span className="ml-2 font-semibold text-amber-300">PAUSED</span>}
        </div>
        <div>Round: {session.roundNumber}</div>
        {round && <div className="truncate text-slate-400">{round.prompt}</div>}
        {sessionResult && (
          <div className="text-slate-300">
            Session winner:{' '}
            {sessionResult.winnerCatIds.length === 0
              ? 'none'
              : sessionResult.winnerCatIds
                  .map((id) => snapshot.cats.find((c) => c.id === id)?.name ?? id)
                  .join(', ')}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          className={buttonClass}
          disabled={session.state !== 'idle' || snapshot.unfinishedSession !== null}
          onClick={() => host({ type: 'startSession' })}
        >
          Start
        </button>
        <button className={buttonClass} disabled={!canNext} onClick={() => host({ type: 'nextRound' })}>
          Next round
        </button>
        <button
          className={buttonClass}
          disabled={!running}
          onClick={() => host({ type: session.paused ? 'resume' : 'pause' })}
        >
          {session.paused ? 'Resume' : 'Pause'}
        </button>
        <button
          className="rounded-md bg-rose-600 px-3 py-2 text-sm font-semibold hover:bg-rose-500 disabled:opacity-40"
          disabled={!running}
          onClick={() => host({ type: 'endSession' })}
        >
          End
        </button>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={session.autoAdvance}
          onChange={(e) => host({ type: 'setAutoAdvance', enabled: e.target.checked })}
        />
        Auto-advance to the next round after intermission
      </label>
    </Panel>
  );
}

/** Music on/off and master volume; core keeps them, so a reloaded overlay follows them too. */
function Audio({ send }: { send: Send }) {
  const audio = useAdmin((s) => s.snapshot?.audio);
  if (!audio) return null;
  const host = (command: HostCommand) => send({ type: 'host.command', command });
  return (
    <Panel title={vi.audioControls.title}>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={audio.musicOn}
          onChange={(e) => host({ type: 'setMusic', enabled: e.target.checked })}
        />
        {vi.audioControls.music}
      </label>
      <label className="mt-3 flex items-center gap-3 text-sm">
        <span className="shrink-0">{vi.audioControls.masterVolume}</span>
        <input
          type="range"
          className="flex-1 accent-sky-500"
          min={0}
          max={1}
          step={0.05}
          value={audio.masterVolume}
          onChange={(e) => host({ type: 'setMasterVolume', volume: Number(e.target.value) })}
        />
        <span className="w-10 text-right font-mono">{vi.audioControls.percent(audio.masterVolume)}</span>
      </label>
    </Panel>
  );
}

function Simulator({ send, enabled }: { send: Send; enabled: boolean }) {
  const [userId, setUserId] = useState('test-user');
  const [nickname, setNickname] = useState('Tester');
  const [text, setText] = useState('1');

  const [autoAnswer, setAutoAnswer] = useState(false);
  const answering = useAdmin(
    (s) => s.snapshot?.session.state === 'answering' && !s.snapshot.session.paused,
  );
  const roundId = useAdmin((s) => s.snapshot?.round?.roundId);

  // With auto-answer on, the fake viewers answer each new round once it opens.
  // Core sends `round.opened` before `session.state`, so wait for both the new round
  // and the answering state; remember the round so a resume doesn't answer it twice.
  const answeredRound = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !autoAnswer || !answering || !roundId) return;
    if (answeredRound.current === roundId) return;
    answeredRound.current = roundId;
    send({ type: 'admin.simulateAnswers' });
  }, [enabled, autoAnswer, answering, roundId, send]);

  const simulate = (event: LiveEvent) => send({ type: 'admin.simulate', event });
  const user = () => ({ userId, nickname, ts: Date.now() });

  const sendChat = (e: FormEvent) => {
    e.preventDefault();
    simulate({ type: 'chat', ...user(), avatar: '', text });
  };

  return (
    <Panel title="Simulate (mock bridge)">
      {!enabled && (
        <p className="mb-3 text-sm text-amber-400">
          Simulation is only available with BRIDGE_MODE=mock.
        </p>
      )}
      <fieldset disabled={!enabled} className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {[1, 20, 100].map((count) => (
            <button
              key={count}
              className={buttonClass}
              onClick={() => send({ type: 'admin.simulateViewers', count })}
            >
              +{count} viewers
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            className={buttonClass}
            disabled={!answering}
            onClick={() => send({ type: 'admin.simulateAnswers' })}
          >
            Viewers answer
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoAnswer}
              onChange={(e) => setAutoAnswer(e.target.checked)}
            />
            Answer every round
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input className={inputClass} value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="userId" />
          <input className={inputClass} value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="nickname" />
        </div>

        <form onSubmit={sendChat} className="flex gap-2">
          <input className={inputClass} value={text} onChange={(e) => setText(e.target.value)} placeholder="comment" />
          <button className={buttonClass}>Comment</button>
        </form>

        <GiftSimulator send={send} />

        <div className="flex gap-2">
          <button className={buttonClass} onClick={() => simulate({ type: 'like', userId, count: 15, ts: Date.now() })}>
            Like x15
          </button>
          <button className={buttonClass} onClick={() => simulate({ type: 'follow', ...user() })}>
            Follow
          </button>
          <button
            className={buttonClass}
            onClick={() => simulate({ type: 'streamEnd', ts: Date.now() })}
          >
            Stream end
          </button>
        </div>
      </fieldset>
    </Panel>
  );
}

/** Fake viewers in one "Mưa quà". */
const GIFT_RAIN_VIEWERS = 30;

/** The simulator's choice for a gift no config lists. */
const UNKNOWN_GIFT = 'unknown';
/** A gift id no config lists (configured ids are positive), so core treats the gift as unknown. */
const UNKNOWN_GIFT_ID = 0;

/**
 * One finished gift streak: a configured gift or an unknown one with its
 * diamonds, a repeat count, and a fake giver in a chosen team or without one.
 */
function GiftSimulator({ send }: { send: Send }) {
  const cats = useAdmin((s) => s.snapshot?.cats);
  const [choice, setChoice] = useState(String(knownGifts[0]?.giftId ?? UNKNOWN_GIFT));
  const [unknownDiamonds, setUnknownDiamonds] = useState(10);
  const [repeat, setRepeat] = useState(1);
  const [giver, setGiver] = useState('1');

  const known = knownGifts.find((g) => String(g.giftId) === choice);
  const gift = known
    ? { giftId: known.giftId, giftName: known.name, diamonds: known.diamonds }
    : { giftId: UNKNOWN_GIFT_ID, giftName: 'Unknown gift', diamonds: Math.max(0, Math.floor(unknownDiamonds)) };
  const repeatCount = Math.max(1, Math.floor(repeat));
  const catId = giver === 'none' ? null : (Number(giver) as CatId);
  const teamName = (id: number) => cats?.find((c) => c.id === id)?.name ?? `team ${id}`;

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <select className={inputClass} value={choice} onChange={(e) => setChoice(e.target.value)} title="gift">
          {knownGifts.map((g) => (
            <option key={g.giftId} value={g.giftId}>
              {g.name} ({g.diamonds} diamonds)
            </option>
          ))}
          <option value={UNKNOWN_GIFT}>Unknown gift</option>
        </select>
        {!known && (
          <input
            className={`${inputClass} w-28`}
            type="number"
            min={0}
            value={unknownDiamonds}
            onChange={(e) => setUnknownDiamonds(Number(e.target.value))}
            title="diamonds per gift"
          />
        )}
      </div>
      <div className="flex gap-2">
        <input
          className={`${inputClass} w-20`}
          type="number"
          min={1}
          value={repeat}
          onChange={(e) => setRepeat(Number(e.target.value))}
          title="repeat count"
        />
        <select className={inputClass} value={giver} onChange={(e) => setGiver(e.target.value)} title="giver">
          {[1, 2, 3, 4].map((id) => (
            <option key={id} value={id}>
              Giver in {teamName(id)}
            </option>
          ))}
          <option value="none">Giver without a team</option>
        </select>
        <button className={buttonClass} onClick={() => send({ type: 'admin.simulateGift', gift, repeatCount, catId })}>
          Gift
        </button>
      </div>
      <div className="text-xs text-slate-400">Streak total: {gift.diamonds * repeatCount} diamonds</div>
      <button
        className={buttonClass}
        onClick={() => send({ type: 'admin.simulateGiftRain', count: GIFT_RAIN_VIEWERS })}
        title={`${GIFT_RAIN_VIEWERS} fake viewers each send a random gift`}
      >
        {vi.giftSimulator.rain}
      </button>
    </div>
  );
}

function summarize(event: StageEvent): string {
  switch (event.type) {
    case 'debug.event': {
      const { type: _type, ...rest } = event.event;
      return `${event.event.type} ${JSON.stringify(rest)}`;
    }
    case 'state.snapshot':
      return 'snapshot';
    default: {
      const { type: _type, ...rest } = event;
      return JSON.stringify(rest);
    }
  }
}

function Log() {
  const { log, clearLog } = useAdmin();
  return (
    <Panel title="Event log">
      <button className="mb-2 text-xs text-slate-400 hover:text-slate-200" onClick={clearLog}>
        Clear
      </button>
      <div className="h-[60vh] overflow-auto font-mono text-xs">
        {log.map((entry) => (
          <div key={entry.seq} className="flex gap-2 border-b border-slate-800 py-1">
            <span className="w-10 shrink-0 text-slate-500">{entry.seq}</span>
            <span className="w-28 shrink-0 text-sky-400">{entry.event.type}</span>
            <span className="break-all text-slate-300">{summarize(entry.event)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function App({ send }: { send: Send }) {
  const mode = useAdmin((s) => s.snapshot?.bridge.mode);
  return (
    <main className="mx-auto grid max-w-6xl gap-4 p-6 md:grid-cols-[380px_1fr]">
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Miu Arena · Admin</h1>
        <UnfinishedSession send={send} />
        <Warnings send={send} />
        <Status send={send} />
        <Session send={send} />
        <Audio send={send} />
        <Teams />
        <Simulator send={send} enabled={mode === 'mock'} />
      </div>
      <Log />
    </main>
  );
}
