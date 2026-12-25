import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyStageEvent,
  type AudioSettings,
  type GameSnapshot,
  type LiveEvent,
  type StageEvent,
} from '@miu/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readGiftCatalog } from '@miu/shared/config-files';
import { systemClock } from '../src/clock.js';
import { ROOT_DIR, type CatConfig, type GameConfig } from '../src/config.js';
import { MockBridge } from '../src/bridge/mock.js';
import { GameEngine } from '../src/game/engine.js';
import { createSanitizer } from '../src/moderation.js';
import {
  createQuestionBank,
  type FillInQuestion,
  type MultipleChoiceQuestion,
  type Question,
} from '../src/questions/index.js';
import { openStore, type Store } from '../src/store/index.js';
import { vi as locale } from '@miu/shared/i18n/vi';

/** A cat's outfits as in the shipped manifest: default, then unlocks at levels 2, 4 and 7. */
const outfitsFor = (color: string): CatConfig['outfits'] => [
  { id: 'default', unlockLevel: 1, border: color, states: ['idle', 'dance', 'sad'] },
  { id: 'outfit-a', unlockLevel: 2, border: '#CBD5E1', states: ['idle', 'dance', 'sad'] },
  { id: 'outfit-b', unlockLevel: 4, border: '#FACC15', states: ['idle', 'dance', 'sad'] },
  { id: 'outfit-c', unlockLevel: 7, border: ['#F59E0B', '#8B5CF6'], states: ['idle', 'dance', 'sad'] },
];

const cats: CatConfig[] = [
  { id: 1, name: 'Cat 1', color: '#111111', outfits: outfitsFor('#111111') },
  { id: 2, name: 'Cat 2', color: '#222222', outfits: outfitsFor('#222222') },
  { id: 3, name: 'Cat 3', color: '#333333', outfits: outfitsFor('#333333') },
  { id: 4, name: 'Cat 4', color: '#444444', outfits: outfitsFor('#444444') },
];

const game = {
  teams: { maxSwitchesPerSession: 1, activeTeamMemberWindowSeconds: 180 },
  round: {
    answeringSeconds: 20,
    revealSeconds: 4,
    celebrateSeconds: 6,
    intermissionSeconds: [10, 15],
    // Most tests drive rounds by hand; the host-control tests turn this on.
    autoAdvance: false,
    fillInMaxGuesses: 3,
    fillInTypoMinLength: 6,
  },
  session: { checkpointIntervalRounds: 3, summarySeconds: 20 },
  questions: { repeatWindowDays: 7 },
  scoring: { correctPoints: 10, speedBonus: [5, 3, 2], comebackMultiplier: 1.2 },
  commands: { scoreCooldownSeconds: 30 },
  care: { maxQueuedActions: 5, actionSeconds: 4 },
  progression: {
    levelBase: 500,
    levelExponent: 1.5,
    sessionWinnerBonus: 0.2,
    weeklyResetUtcOffsetHours: 7,
  },
} as GameConfig;

/** The shipped gift rules: a Rose (5655) is kibble, 3,000 diamonds or more is a room event. */
const giftCatalog = readGiftCatalog(ROOT_DIR);

const questions: MultipleChoiceQuestion[] = [
  {
    id: 'q1',
    topic: 'animals',
    kind: 'multipleChoice',
    prompt: 'Question one?',
    choices: ['one A', 'one B', 'one C', 'one D'],
    answer: 'B',
  },
  {
    id: 'q2',
    topic: 'general',
    kind: 'multipleChoice',
    prompt: 'Question two?',
    choices: ['two A', 'two B', 'two C', 'two D'],
    answer: 'D',
  },
];

/**
 * An engine on a real SQLite store holding `roundQuestions`. Pass `store` to
 * share one database between engines (a later session, or core after a
 * restart). The random source picks the first eligible question, so rounds
 * follow the bank's id order.
 */
function setup(
  roundQuestions: readonly Question[] = questions,
  scoring: Partial<GameConfig['scoring']> = {},
  options: {
    store?: Store;
    round?: Partial<GameConfig['round']>;
    teams?: Partial<GameConfig['teams']>;
    progression?: Partial<GameConfig['progression']>;
    audio?: AudioSettings;
  } = {},
) {
  const store = options.store ?? openStore(':memory:');
  if (!options.store) store.syncQuestions(roundQuestions);
  const events: StageEvent[] = [];
  const engine = new GameEngine({
    game: {
      ...game,
      teams: { ...game.teams, ...options.teams },
      round: { ...game.round, ...options.round },
      scoring: { ...game.scoring, ...scoring },
      progression: { ...game.progression, ...options.progression },
    },
    cats,
    gifts: giftCatalog,
    bridgeMode: 'mock',
    audio: options.audio ?? { musicOn: true, masterVolume: 1 },
    sanitize: createSanitizer(['badname']),
    emit: (e) => events.push(e),
    clock: systemClock,
    store,
    // The shortest intermission in the configured range.
    random: () => 0,
    questions: createQuestionBank({
      store,
      clock: systemClock,
      random: () => 0,
      repeatWindowDays: game.questions.repeatWindowDays,
    }),
  });
  const chat = (userId: string, text: string, nickname = userId): LiveEvent => ({
    type: 'chat',
    userId,
    nickname,
    avatar: '',
    text,
    ts: 0,
  });
  const ofType = <T extends StageEvent['type']>(type: T) =>
    events.filter((e): e is Extract<StageEvent, { type: T }> => e.type === type);
  return { engine, events, chat, ofType, store };
}

describe('GameEngine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('emits every live event to the debug feed', () => {
    const { engine, ofType } = setup();
    engine.handle({ type: 'like', userId: 'u1', count: 5, ts: 0 });
    expect(ofType('debug.event')).toHaveLength(1);
  });

  it('joins teams from chat commands and tracks counts', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u2', '1'));
    engine.handle(chat('u3', '3'));
    engine.handle(chat('u4', 'hello'));

    expect(ofType('team.joined')).toHaveLength(3);
    expect(engine.snapshot().teams).toEqual([
      { catId: 1, members: 2 },
      { catId: 2, members: 0 },
      { catId: 3, members: 1 },
      { catId: 4, members: 0 },
    ]);
  });

  it('allows one switch per session, then ignores further switches', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u1', '2'));
    engine.handle(chat('u1', '3'));

    const joins = ofType('team.joined');
    expect(joins.map((j) => [j.catId, j.switched])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(engine.snapshot().teams.find((t) => t.catId === 2)?.members).toBe(1);
  });

  it('sanitizes nicknames before emitting them', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '2', 'badname'));
    expect(ofType('team.joined')[0]?.nickname).toBe('*******');
  });

  it('tells the overlay about a follow with the sanitized nickname, so the overlay builds the toast', () => {
    const { engine, ofType } = setup();
    engine.handle({ type: 'follow', userId: 'u9', nickname: 'badname', ts: 0 });
    expect(ofType('viewer.followed')).toEqual([
      { type: 'viewer.followed', userId: 'u9', nickname: '*******' },
    ]);
    expect(ofType('toast')).toEqual([]);
  });

  it('tracks viewers and bridge status in the snapshot', () => {
    const { engine } = setup();
    engine.handle({ type: 'viewers', count: 42, ts: 0 });
    engine.handle({ type: 'connection', status: 'connected' });
    const snapshot = engine.snapshot();
    expect(snapshot.viewers).toBe(42);
    expect(snapshot.bridge).toMatchObject({ mode: 'mock', status: 'connected' });
  });

  it('shows the reconnect attempt in the bridge status, and drops it once connected again', () => {
    const { engine, ofType } = setup();
    engine.handle({ type: 'connection', status: 'notLive', attempt: 2, maxAttempts: 10, detail: 'offline' });
    expect(engine.snapshot().bridge).toEqual({
      mode: 'mock',
      status: 'notLive',
      attempt: 2,
      maxAttempts: 10,
      detail: 'offline',
    });
    engine.handle({ type: 'connection', status: 'connected', detail: '@miu' });
    expect(engine.snapshot().bridge).toEqual({ mode: 'mock', status: 'connected', detail: '@miu' });
    expect(ofType('bridge.status').at(-1)).toEqual({
      type: 'bridge.status',
      bridge: { mode: 'mock', status: 'connected', detail: '@miu' },
    });
  });
});

describe('GameEngine session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts idle, and Start session moves to the lobby', () => {
    const { engine, ofType } = setup();
    expect(engine.snapshot().session.state).toBe('idle');

    expect(engine.command({ type: 'startSession' })).toEqual({ ok: true });

    expect(ofType('session.state').at(-1)?.session.state).toBe('lobby');
    expect(engine.snapshot().session.state).toBe('lobby');
    expect(engine.snapshot().round).toBeNull();
  });

  it('rejects Next round before the session has started', () => {
    const { engine, ofType } = setup();
    expect(engine.command({ type: 'nextRound' })).toMatchObject({ ok: false });
    expect(ofType('round.opened')).toHaveLength(0);
    expect(engine.snapshot().session.state).toBe('idle');
  });

  it('Next round in the lobby opens a multiple-choice round with a countdown', () => {
    const { engine, ofType } = setup();
    vi.setSystemTime(1_000_000);
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });

    const opened = ofType('round.opened');
    expect(opened).toHaveLength(1);
    expect(opened[0]?.round).toMatchObject({
      number: 1,
      prompt: 'Question one?',
      choices: ['one A', 'one B', 'one C', 'one D'],
      endsAt: 1_000_000 + 20_000,
      answeredByTeam: { 1: 0, 2: 0, 3: 0, 4: 0 },
      result: null,
    });
    expect(ofType('session.state').at(-1)?.session).toEqual({
      state: 'answering',
      roundNumber: 1,
      autoAdvance: false,
      paused: false,
    });
    // A client that connects now renders the open round.
    expect(engine.snapshot().session.state).toBe('answering');
    expect(engine.snapshot().round).toEqual(opened[0]?.round);
  });

  it('runs a round: answers, reveal after the answer window, then intermission', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1', 'Lan'));
    engine.handle(chat('u2', '2', 'Minh'));
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });

    engine.handle(chat('u1', 'B', 'Lan'));
    engine.handle(chat('u2', 'C', 'Minh'));
    expect(ofType('round.tick').at(-1)?.answeredByTeam).toEqual({ 1: 1, 2: 1, 3: 0, 4: 0 });
    expect(engine.snapshot().round?.answeredByTeam).toEqual({ 1: 1, 2: 1, 3: 0, 4: 0 });

    vi.advanceTimersByTime(19_999);
    expect(ofType('round.closed')).toHaveLength(0);
    vi.advanceTimersByTime(1);

    const closed = ofType('round.closed');
    expect(closed).toHaveLength(1);
    expect(closed[0]?.result).toMatchObject({
      answer: 'B',
      // 10 points plus the speed bonus for the fastest correct answer.
      correctPlayers: [{ userId: 'u1', nickname: 'Lan', catId: 1, points: 15 }],
    });
    expect(engine.snapshot().session.state).toBe('reveal');
    expect(engine.snapshot().round?.result).toEqual(closed[0]?.result);

    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().session.state).toBe('celebrate');
    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(engine.snapshot().round).toBeNull();
    expect(ofType('session.state').map((e) => e.session.state)).toEqual([
      'lobby',
      'answering',
      'reveal',
      'celebrate',
      'intermission',
    ]);

    // Intermission waits for the host.
    vi.advanceTimersByTime(60_000);
    expect(ofType('round.opened')).toHaveLength(1);
    engine.command({ type: 'nextRound' });
    expect(ofType('round.opened')[1]?.round).toMatchObject({ number: 2, prompt: 'Question two?' });
  });

  function openFirstRound() {
    const ctx = setup();
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    return ctx;
  }

  const correctIds = (ctx: ReturnType<typeof setup>) =>
    ctx.ofType('round.closed').at(-1)?.result.correctPlayers.map((p) => p.userId);

  it("counts only a player's first answer", () => {
    const ctx = openFirstRound();
    const { engine, chat, ofType } = ctx;
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u2', '2'));
    engine.handle(chat('u1', 'A')); // wrong, and it is the one that counts
    engine.handle(chat('u1', 'B'));
    engine.handle(chat('u2', 'B'));
    engine.handle(chat('u2', 'C'));

    expect(ofType('round.tick')).toHaveLength(2);
    expect(engine.snapshot().round?.answeredByTeam).toEqual({ 1: 1, 2: 1, 3: 0, 4: 0 });
    vi.advanceTimersByTime(20_000);
    expect(correctIds(ctx)).toEqual(['u2']);
  });

  it('accepts the letter in either case with surrounding spaces', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', '3'));
    ctx.engine.handle(ctx.chat('u1', '  b '));
    vi.advanceTimersByTime(20_000);
    expect(correctIds(ctx)).toEqual(['u1']);
  });

  it('treats other comments as chat, so the player can still answer', () => {
    const ctx = openFirstRound();
    const { engine, chat, ofType } = ctx;
    engine.handle(chat('u1', '4'));
    engine.handle(chat('u1', 'hmm a hay b?'));
    engine.handle(chat('u1', 'B.'));
    expect(ofType('round.tick')).toHaveLength(0);

    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(20_000);
    expect(correctIds(ctx)).toEqual(['u1']);
  });

  it('ignores answers outside the answer window', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u1', 'B')); // idle
    engine.command({ type: 'startSession' });
    engine.handle(chat('u1', 'B')); // lobby
    engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(20_000);
    engine.handle(chat('u1', 'B')); // reveal
    expect(ofType('round.closed')[0]?.result.correctPlayers).toEqual([]);
    vi.advanceTimersByTime(4_000);
    engine.handle(chat('u1', 'B')); // intermission

    expect(ofType('round.tick')).toHaveLength(0);
    expect(engine.snapshot().session.state).toBe('intermission');
  });

  it('ignores answers from viewers without a team and never assigns them a team', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B'));
    expect(ctx.ofType('round.tick')).toHaveLength(0);
    vi.advanceTimersByTime(20_000);
    expect(correctIds(ctx)).toEqual([]);
    expect(ctx.ofType('team.joined')).toHaveLength(0);
    expect(ctx.engine.snapshot().teams.every((t) => t.members === 0)).toBe(true);
  });

  it('groups reminders for viewers without a team into one line per round', () => {
    const ctx = openFirstRound();
    for (let i = 1; i <= 80; i++) ctx.engine.handle(ctx.chat(`u${i}`, 'B', `Viewer ${i}`));
    expect(ctx.ofType('team.reminder')).toHaveLength(0);

    vi.advanceTimersByTime(20_000);

    expect(ctx.ofType('team.reminder')).toEqual([
      { type: 'team.reminder', nicknames: ['Viewer 1', 'Viewer 2', 'Viewer 3'], others: 77 },
    ]);
  });

  it('reminds each player at most once per session', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'C', 'Lan'));
    vi.advanceTimersByTime(24_000);
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'D', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', 'D', 'Minh'));
    vi.advanceTimersByTime(24_000);
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'A', 'Lan'));
    vi.advanceTimersByTime(24_000);

    expect(ctx.ofType('team.reminder')).toEqual([
      { type: 'team.reminder', nicknames: ['Lan'], others: 0 },
      { type: 'team.reminder', nicknames: ['Minh'], others: 0 },
    ]);
  });

  it('lets a reminded player join a team and answer normally', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(24_000);
    expect(ctx.ofType('team.reminder')).toHaveLength(1);

    ctx.engine.handle(ctx.chat('u1', '2', 'Lan'));
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'D', 'Lan'));
    vi.advanceTimersByTime(20_000);

    expect(ctx.ofType('round.closed')[1]?.result.correctPlayers).toEqual([
      { userId: 'u1', nickname: 'Lan', catId: 2, points: 15 },
    ]);
    expect(ctx.ofType('team.reminder')).toHaveLength(1);
  });

  it('drops a player from the reminder once they join before the answer window closes', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('team.reminder')).toHaveLength(0);
  });

  it('only reminds for answers inside the answer window', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', 'B'));
    engine.command({ type: 'startSession' });
    engine.handle(chat('u1', 'B'));
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u2', 'hello'));
    vi.advanceTimersByTime(20_000);
    engine.handle(chat('u3', 'B'));
    vi.advanceTimersByTime(4_000);
    expect(ofType('team.reminder')).toHaveLength(0);
  });

  it('shows sanitized nicknames in the reminder', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B', 'badname'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('team.reminder')[0]?.nicknames).toEqual(['*******']);
  });

  it('lets a viewer who joins while the round is open answer it', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', '3'));
    expect(ctx.ofType('team.joined')).toHaveLength(1);
    ctx.engine.handle(ctx.chat('u1', 'B'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers).toEqual([
      { userId: 'u1', nickname: 'u1', catId: 3, points: 15 },
    ]);
  });

  it('keeps points with the team the player answered for', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', 'B'));
    ctx.engine.handle(ctx.chat('u1', '2'));
    expect(ctx.engine.snapshot().round?.answeredByTeam).toEqual({ 1: 1, 2: 0, 3: 0, 4: 0 });
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers[0]?.catId).toBe(1);
  });

  it('accepts team joins in every state', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.command({ type: 'startSession' });
    engine.handle(chat('u2', '2'));
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u3', '3'));
    vi.advanceTimersByTime(20_000);
    engine.handle(chat('u4', '4'));
    vi.advanceTimersByTime(4_000);
    engine.handle(chat('u5', '1'));
    expect(ofType('team.joined')).toHaveLength(5);
  });

  it('rejects Start once a session is running', () => {
    const { engine, ofType } = openFirstRound();
    expect(engine.command({ type: 'startSession' })).toMatchObject({ ok: false });
    expect(engine.command({ type: 'nextRound' })).toMatchObject({ ok: false });
    expect(ofType('round.opened')).toHaveLength(1);
  });

  it('keeps a client that applies every event equal to a fresh snapshot', () => {
    const { engine, events, chat } = setup();
    const initial = engine.snapshot();
    const client = () => events.reduce(applyStageEvent, initial);

    engine.handle(chat('u1', '1'));
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'b'));
    engine.handle(chat('u2', '2'));
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(20_000);
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(4_000);
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(client()).toEqual(engine.snapshot());
  });
});

describe('GameEngine host controls', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Joins u1 to team 1 and u2 to team 2, then starts a session with auto-advance on. */
  function startSession(round: Partial<GameConfig['round']> = {}) {
    const ctx = setup(questions, {}, { round: { autoAdvance: true, ...round } });
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u2', '2'));
    ctx.engine.command({ type: 'startSession' });
    const state = () => ctx.engine.snapshot().session.state;
    return { ...ctx, state };
  }

  it('advances from intermission to the next round on its own after the intermission', () => {
    const { engine, chat, ofType, state } = startSession();
    expect(engine.snapshot().session.autoAdvance).toBe(true);
    engine.command({ type: 'nextRound' });

    // Round 1 has a winner (answer B): answering 20 s, reveal 4 s, celebrate 6 s.
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(20_000 + 4_000 + 6_000);
    expect(state()).toBe('intermission');
    vi.advanceTimersByTime(9_999);
    expect(ofType('round.opened')).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(state()).toBe('answering');
    expect(ofType('round.opened')[1]?.round.number).toBe(2);

    // Round 2 has no winner: answering, reveal, then intermission.
    vi.advanceTimersByTime(20_000 + 4_000 + 10_000);
    expect(state()).toBe('answering');
    expect(ofType('round.opened')[2]?.round.number).toBe(3);

    vi.advanceTimersByTime(20_000 + 4_000 + 10_000);
    expect(ofType('round.opened').map((e) => e.round.number)).toEqual([1, 2, 3, 4]);
    expect(ofType('round.closed')).toHaveLength(3);
    // The first round still waits for the host.
    expect(ofType('session.state').map((e) => e.session.state).slice(0, 2)).toEqual([
      'lobby',
      'answering',
    ]);
  });

  it('waits in intermission for Next round when auto-advance is off', () => {
    const { engine, ofType, state } = startSession();
    expect(engine.command({ type: 'setAutoAdvance', enabled: false })).toEqual({ ok: true });
    expect(ofType('session.state').at(-1)?.session.autoAdvance).toBe(false);
    engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(20_000 + 4_000 + 60_000);
    expect(state()).toBe('intermission');
    expect(ofType('round.opened')).toHaveLength(1);

    engine.command({ type: 'nextRound' });
    expect(ofType('round.opened')).toHaveLength(2);
  });

  it('starts the intermission countdown when auto-advance is turned back on', () => {
    const { engine, ofType, state } = startSession({ autoAdvance: false });
    engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(20_000 + 4_000 + 30_000);
    expect(state()).toBe('intermission');

    engine.command({ type: 'setAutoAdvance', enabled: true });
    vi.advanceTimersByTime(9_999);
    expect(state()).toBe('intermission');
    vi.advanceTimersByTime(1);
    expect(state()).toBe('answering');
    expect(ofType('round.opened')).toHaveLength(2);
  });

  it('pause mid-answer-window freezes the countdown and resume continues from the time left', () => {
    const { engine, chat, ofType, state } = startSession();
    engine.command({ type: 'nextRound' });
    expect(ofType('round.opened')[0]?.round.endsAt).toBe(1_000_000 + 20_000);

    vi.advanceTimersByTime(8_000);
    expect(engine.command({ type: 'pause' })).toEqual({ ok: true });
    expect(ofType('session.state').at(-1)?.session).toMatchObject({ state: 'answering', paused: true });
    expect(engine.snapshot().session.paused).toBe(true);
    // A paused round still shows on the overlay.
    expect(engine.snapshot().round?.number).toBe(1);

    vi.advanceTimersByTime(120_000);
    expect(state()).toBe('answering');
    expect(ofType('round.closed')).toHaveLength(0);

    expect(engine.command({ type: 'resume' })).toEqual({ ok: true });
    expect(engine.snapshot().session.paused).toBe(false);
    const reopened = ofType('round.opened');
    expect(reopened).toHaveLength(2);
    // 12 s were left when the host paused.
    expect(reopened[1]?.round).toMatchObject({ roundId: 'round-1', endsAt: 1_128_000 + 12_000 });
    expect(engine.snapshot().round?.endsAt).toBe(1_128_000 + 12_000);

    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(11_999);
    expect(ofType('round.closed')).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(state()).toBe('reveal');
    expect(ofType('round.closed')[0]?.result.correctPlayers.map((p) => p.userId)).toEqual(['u1']);
  });

  it('ignores answers sent while paused, but still lets viewers join a team', () => {
    const { engine, chat, ofType } = startSession();
    engine.command({ type: 'nextRound' });
    engine.command({ type: 'pause' });

    engine.handle(chat('u1', 'B'));
    engine.handle(chat('u3', '3'));
    engine.handle(chat('u4', 'B'));
    expect(ofType('round.tick')).toHaveLength(0);
    expect(ofType('team.joined').at(-1)).toMatchObject({ userId: 'u3', catId: 3 });

    engine.command({ type: 'resume' });
    engine.handle(chat('u3', 'B'));
    vi.advanceTimersByTime(20_000);
    expect(ofType('round.closed')[0]?.result.correctPlayers.map((p) => p.userId)).toEqual(['u3']);
    // u4 has no team and tried to answer only while paused: no reminder.
    expect(ofType('team.reminder')).toHaveLength(0);
  });

  it('pauses reveal, celebrate and intermission, and rejects Next round while paused', () => {
    const { engine, chat, state } = startSession();
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(20_000 + 1_000);
    engine.command({ type: 'pause' });
    vi.advanceTimersByTime(60_000);
    expect(state()).toBe('reveal');
    engine.command({ type: 'resume' });
    vi.advanceTimersByTime(3_000);
    expect(state()).toBe('celebrate');

    vi.advanceTimersByTime(6_000 + 2_000);
    expect(state()).toBe('intermission');
    engine.command({ type: 'pause' });
    expect(engine.command({ type: 'nextRound' })).toMatchObject({ ok: false });
    vi.advanceTimersByTime(60_000);
    expect(state()).toBe('intermission');
    engine.command({ type: 'resume' });
    vi.advanceTimersByTime(7_999);
    expect(state()).toBe('intermission');
    vi.advanceTimersByTime(1);
    expect(state()).toBe('answering');
  });

  it('rejects Pause when idle or already paused, and Resume when not paused', () => {
    const { engine } = setup();
    expect(engine.command({ type: 'pause' })).toMatchObject({ ok: false });
    engine.command({ type: 'startSession' });
    expect(engine.command({ type: 'resume' })).toMatchObject({ ok: false });
    expect(engine.command({ type: 'pause' })).toEqual({ ok: true });
    expect(engine.command({ type: 'pause' })).toMatchObject({ ok: false });
  });

  it('turning auto-advance off during intermission stops the countdown', () => {
    const { engine, state } = startSession();
    engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(20_000 + 4_000 + 5_000);
    engine.command({ type: 'setAutoAdvance', enabled: false });
    vi.advanceTimersByTime(60_000);
    expect(state()).toBe('intermission');
  });
});

describe('GameEngine end session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** u1 on team 1, u2 on team 2; round 1 (answer B) is won by team 1 (u1 15 points), then intermission. */
  function afterOneRound() {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(20_000 + 4_000 + 6_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');
    return ctx;
  }

  const roundOneResult = {
    teams: [
      { catId: 1, sessionScore: 15, roundsWon: 1 },
      { catId: 2, sessionScore: 0, roundsWon: 0 },
      { catId: 3, sessionScore: 0, roundsWon: 0 },
      { catId: 4, sessionScore: 0, roundsWon: 0 },
    ],
    winnerCatIds: [1],
    players: [{ userId: 'u1', nickname: 'Lan', catId: 1, points: 15 }],
    rounds: 1,
    // Team 1 scored 15 and won the session: 15 × 1.2 = 18 EXP, short of level 2.
    catExpGained: { 1: 18, 2: 0, 3: 0, 4: 0 },
    levelUps: [],
  };

  it('End in intermission goes to summary and publishes the session result', () => {
    const { engine, ofType } = afterOneRound();
    expect(engine.command({ type: 'endSession' })).toEqual({ ok: true });

    expect(engine.snapshot().session).toMatchObject({ state: 'summary', roundNumber: 1 });
    expect(ofType('session.result')).toEqual([{ type: 'session.result', result: roundOneResult }]);
    expect(engine.snapshot().sessionResult).toEqual(roundOneResult);
  });

  it.each([
    ['answering', 0],
    ['reveal', 20_000],
    ['celebrate', 20_000 + 4_000],
  ] as const)('End during %s discards that round', (phase, elapsed) => {
    const { engine, chat, ofType } = afterOneRound();
    // Round 2 (answer D): u2 answers correctly, so team 2 would win it.
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u2', 'D', 'Minh'));
    vi.advanceTimersByTime(elapsed);
    expect(engine.snapshot().session.state).toBe(phase);

    engine.command({ type: 'endSession' });

    expect(engine.snapshot().session).toMatchObject({ state: 'summary', roundNumber: 1 });
    expect(ofType('session.result').at(-1)?.result).toEqual(roundOneResult);
    expect(engine.snapshot().round).toBeNull();
    // Team 1 won the session on round 1 alone: its cat dances, the others look sad.
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });
    // The discarded round never reaches reveal or celebrate afterwards.
    const closedBefore = ofType('round.closed').length;
    vi.advanceTimersByTime(30_000);
    expect(ofType('round.closed')).toHaveLength(closedBefore);
  });

  it('the session winner dances and the other cats look sad through summary, then all go idle', () => {
    const { engine, ofType } = afterOneRound();
    const before = ofType('cat.play').length;
    engine.command({ type: 'endSession' });

    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });
    expect(ofType('cat.play').slice(before).map((e) => [e.catId, e.state])).toEqual([
      [1, 'dance'],
      [2, 'sad'],
      [3, 'sad'],
      [4, 'sad'],
    ]);

    vi.advanceTimersByTime(20_000);
    expect(engine.snapshot().session.state).toBe('idle');
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('every cat that shares the session win dances', () => {
    // No comeback boost, so team 3's round 2 ties team 1's round 1.
    const ctx = setup(questions, { comebackMultiplier: 1 });
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u3', '3'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'B'));
    vi.advanceTimersByTime(30_000);
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u3', 'D'));
    vi.advanceTimersByTime(30_000);
    expect(ctx.engine.snapshot().leaderboard.teams.filter((t) => t.sessionScore === 15)).toHaveLength(2);

    ctx.engine.command({ type: 'endSession' });

    expect(ctx.engine.snapshot().sessionResult?.winnerCatIds).toEqual([1, 3]);
    expect(ctx.engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'dance', 4: 'sad' });
  });

  it('with no session winner every cat stays idle through summary', () => {
    const ctx = setup();
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'endSession' });

    expect(ctx.engine.snapshot().session.state).toBe('summary');
    expect(ctx.engine.snapshot().sessionResult?.winnerCatIds).toEqual([]);
    expect(ctx.engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('End while paused discards the paused round', () => {
    const { engine, chat, ofType } = afterOneRound();
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u2', 'D'));
    engine.command({ type: 'pause' });
    engine.command({ type: 'endSession' });
    expect(engine.snapshot().session).toMatchObject({ state: 'summary', paused: false });
    expect(ofType('session.result').at(-1)?.result).toEqual(roundOneResult);
  });

  it('rejects team joins during summary, then returns to idle with a fresh session', () => {
    const { engine, chat, ofType } = afterOneRound();
    engine.command({ type: 'endSession' });
    const joins = ofType('team.joined').length;
    engine.handle(chat('u3', '3'));
    expect(ofType('team.joined')).toHaveLength(joins);
    expect(engine.command({ type: 'startSession' })).toMatchObject({ ok: false });
    expect(engine.command({ type: 'endSession' })).toMatchObject({ ok: false });

    vi.advanceTimersByTime(19_999);
    expect(engine.snapshot().session.state).toBe('summary');
    vi.advanceTimersByTime(1);

    const snapshot = engine.snapshot();
    expect(snapshot.session).toMatchObject({ state: 'idle', roundNumber: 0 });
    expect(snapshot.sessionResult).toBeNull();
    expect(snapshot.teams.every((t) => t.members === 0)).toBe(true);
    expect(snapshot.leaderboard.teams.every((t) => t.sessionScore === 0 && t.roundsWon === 0)).toBe(true);
    expect(snapshot.leaderboard.players).toEqual([]);

    // Joins work again, and a new session starts from zero.
    engine.handle(chat('u3', '3'));
    expect(ofType('team.joined').at(-1)).toMatchObject({ userId: 'u3', catId: 3, switched: false });
    expect(engine.command({ type: 'startSession' })).toEqual({ ok: true });
    engine.command({ type: 'nextRound' });
    expect(ofType('round.opened').at(-1)?.round.number).toBe(1);
  });

  it('gives every player a fresh team switch, reminder and !diem cooldown in the next session', () => {
    const { engine, chat, ofType } = afterOneRound();
    // u1 switches (their one switch), u9 without a team is reminded, u2 uses !diem.
    engine.handle(chat('u1', '3'));
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u9', 'A'));
    engine.handle(chat('u2', '!diem'));
    vi.advanceTimersByTime(20_000);
    expect(ofType('team.reminder')).toHaveLength(1);
    engine.command({ type: 'endSession' });
    vi.advanceTimersByTime(20_000);

    engine.handle(chat('u1', '1'));
    engine.handle(chat('u1', '2'));
    expect(ofType('team.joined').slice(-2).map((j) => [j.catId, j.switched])).toEqual([
      [1, false],
      [2, true],
    ]);
    engine.handle(chat('u2', '4'));
    engine.handle(chat('u2', '!diem'));
    expect(ofType('player.score')).toHaveLength(2);

    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u9', 'A'));
    vi.advanceTimersByTime(20_000);
    expect(ofType('team.reminder')).toHaveLength(2);
  });

  it('names every tied team as session winner', () => {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u2', '2'));
    ctx.engine.command({ type: 'startSession' });
    // Round 1 (B): both answer correctly; u1 first. Team 1 wins on the tie-break.
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'B'));
    ctx.engine.handle(ctx.chat('u2', 'B'));
    vi.advanceTimersByTime(30_000);
    // Round 2 (D): team 2 comes back level, on 28 each with one round won each.
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u2', 'D'));
    ctx.engine.handle(ctx.chat('u1', 'D'));
    vi.advanceTimersByTime(30_000);
    ctx.engine.command({ type: 'endSession' });

    const result = ctx.ofType('session.result')[0]?.result;
    expect(result?.teams.slice(0, 2)).toEqual([
      { catId: 1, sessionScore: 28, roundsWon: 1 },
      { catId: 2, sessionScore: 28, roundsWon: 1 },
    ]);
    expect(result?.winnerCatIds).toEqual([1, 2]);
  });

  it('keeps a client that applies every event equal to a fresh snapshot through pause and End', () => {
    const { engine, events, chat } = setup([...questions], {}, { round: { autoAdvance: true } });
    const initial = engine.snapshot();
    const client = () => events.reduce(applyStageEvent, initial);

    engine.handle(chat('u1', '1'));
    engine.command({ type: 'startSession' });
    engine.command({ type: 'setAutoAdvance', enabled: false });
    expect(client()).toEqual(engine.snapshot());
    engine.command({ type: 'setAutoAdvance', enabled: true });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(5_000);
    engine.command({ type: 'pause' });
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(5_000);
    engine.command({ type: 'resume' });
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(15_000 + 4_000);
    engine.command({ type: 'endSession' });
    expect(engine.snapshot().session.state).toBe('summary');
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(20_000);
    expect(engine.snapshot().session.state).toBe('idle');
    expect(client()).toEqual(engine.snapshot());
  });
});

describe('GameEngine round result', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Joins every player (a join is a comment, so they are active), then opens round 1 (answer B). */
  function startRound(
    teams: Record<string, 1 | 2 | 3 | 4>,
    scoring?: Partial<GameConfig['scoring']>,
  ) {
    const ctx = setup(questions, scoring);
    for (const [userId, catId] of Object.entries(teams)) ctx.engine.handle(ctx.chat(userId, String(catId)));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    const answer = (userId: string, letter: string) => ctx.engine.handle(ctx.chat(userId, letter));
    const closed = () => ctx.ofType('round.closed').at(-1)?.result;
    return { ...ctx, answer, closed };
  }

  it('lets a small team beat a big team: round score is points over √active team members', () => {
    const big = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`big${i + 1}`, 1 as const]),
    );
    const { answer, closed } = startRound({ ...big, small: 2 });
    answer('small', 'B'); // fastest: 10 + 5
    answer('big1', 'B'); // 10 + 3
    answer('big2', 'b'); // 10 + 2
    answer('big3', 'B'); // 10
    answer('big4', 'A'); // wrong
    vi.advanceTimersByTime(20_000);

    expect(closed()).toMatchObject({
      answer: 'B',
      // Team 1: (13 + 12 + 10) / √9 = 11.67; team 2: 15 / √1 = 15.
      teamScores: { 1: 11.67, 2: 15, 3: 0, 4: 0 },
      comebackCatIds: [],
      winnerCatId: 2,
      topPlayers: [
        { userId: 'small', catId: 2, points: 15 },
        { userId: 'big1', catId: 1, points: 13 },
        { userId: 'big2', catId: 1, points: 12 },
        { userId: 'big3', catId: 1, points: 10 },
      ],
    });
  });

  it('the winning cat dances for the configured dance length while the others look sad', () => {
    const { engine, answer, ofType } = startRound({ u1: 1, u2: 2, u3: 3 });
    answer('u2', 'B');
    answer('u1', 'C');
    vi.advanceTimersByTime(20_000);
    expect(ofType('cat.play')).toHaveLength(0);

    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().session.state).toBe('celebrate');
    expect(ofType('cat.play').map((e) => [e.catId, e.state])).toEqual([
      [1, 'sad'],
      [2, 'dance'],
      [3, 'sad'],
      [4, 'sad'],
    ]);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'sad', 2: 'dance', 3: 'sad', 4: 'sad' });

    vi.advanceTimersByTime(5_999);
    expect(engine.snapshot().session.state).toBe('celebrate');
    vi.advanceTimersByTime(1);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
    expect(ofType('cat.play').slice(4).map((e) => e.state)).toEqual(['idle', 'idle', 'idle', 'idle']);
  });

  it('shows each new cat in its default outfit, with every outfit its manifest lists', () => {
    const { engine } = setup();
    expect(engine.snapshot().cats.map((c) => c.outfitId)).toEqual(['default', 'default', 'default', 'default']);
    expect(engine.snapshot().cats[3]?.outfits).toEqual(outfitsFor('#444444'));
  });

  it('tells the overlay which outfit each cat plays its clip in', () => {
    const { answer, ofType } = startRound({ u1: 1, u2: 2 });
    answer('u2', 'B');
    vi.advanceTimersByTime(24_000);
    expect(ofType('cat.play').map((e) => [e.catId, e.state, e.outfitId])).toEqual([
      [1, 'sad', 'default'],
      [2, 'dance', 'default'],
      [3, 'sad', 'default'],
      [4, 'sad', 'default'],
    ]);
  });

  it('a round with no correct answer has no winner, skips the celebration and leaves cats idle', () => {
    const { engine, answer, closed, ofType } = startRound({ u1: 1, u2: 2 });
    answer('u1', 'A');
    answer('u2', 'C');
    vi.advanceTimersByTime(20_000);

    expect(closed()).toMatchObject({
      answer: 'B',
      correctPlayers: [],
      teamScores: { 1: 0, 2: 0, 3: 0, 4: 0 },
      winnerCatId: null,
      topPlayers: [],
    });

    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(ofType('session.state').map((e) => e.session.state)).not.toContain('celebrate');
    expect(ofType('cat.play')).toHaveLength(0);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('publishes a leaderboard at intermission and applies the comeback multiplier to teams in last place', () => {
    const { engine, answer, closed, ofType } = startRound({ u1: 1, u2: 2, u3: 3 });
    expect(engine.snapshot().leaderboard).toEqual({
      teams: [
        { catId: 1, sessionScore: 0, roundsWon: 0 },
        { catId: 2, sessionScore: 0, roundsWon: 0 },
        { catId: 3, sessionScore: 0, roundsWon: 0 },
        { catId: 4, sessionScore: 0, roundsWon: 0 },
      ],
      players: [],
    });

    // Round 1 (answer B): every team tied at zero, so no comeback.
    answer('u1', 'B'); // 15
    answer('u2', 'B'); // 13
    answer('u3', 'A');
    vi.advanceTimersByTime(20_000 + 4_000);
    expect(ofType('leaderboard')).toHaveLength(0);
    vi.advanceTimersByTime(6_000);

    expect(ofType('leaderboard')).toHaveLength(1);
    expect(ofType('leaderboard')[0]?.leaderboard).toEqual({
      teams: [
        { catId: 1, sessionScore: 15, roundsWon: 1 },
        { catId: 2, sessionScore: 13, roundsWon: 0 },
        { catId: 3, sessionScore: 0, roundsWon: 0 },
        { catId: 4, sessionScore: 0, roundsWon: 0 },
      ],
      players: [
        { userId: 'u1', nickname: 'u1', catId: 1, points: 15 },
        { userId: 'u2', nickname: 'u2', catId: 2, points: 13 },
      ],
    });
    expect(engine.snapshot().leaderboard).toEqual(ofType('leaderboard')[0]?.leaderboard);

    // Round 2 (answer D): teams 3 and 4 are tied for last going in.
    engine.command({ type: 'nextRound' });
    answer('u3', 'D'); // 15 × 1.2
    answer('u2', 'D'); // 13
    vi.advanceTimersByTime(20_000);
    expect(closed()).toMatchObject({
      teamScores: { 1: 0, 2: 13, 3: 18, 4: 0 },
      comebackCatIds: [3, 4],
      winnerCatId: 3,
    });

    vi.advanceTimersByTime(4_000 + 6_000);
    expect(engine.snapshot().leaderboard).toEqual({
      teams: [
        { catId: 2, sessionScore: 26, roundsWon: 0 },
        { catId: 3, sessionScore: 18, roundsWon: 1 },
        { catId: 1, sessionScore: 15, roundsWon: 1 },
        { catId: 4, sessionScore: 0, roundsWon: 0 },
      ],
      players: [
        { userId: 'u2', nickname: 'u2', catId: 2, points: 26 },
        { userId: 'u1', nickname: 'u1', catId: 1, points: 15 },
        { userId: 'u3', nickname: 'u3', catId: 3, points: 15 },
      ],
    });
  });

  it('breaks a tied round in favour of the team that answered correctly first', () => {
    const { answer, closed } = startRound({ u1: 1, u2: 2 }, { speedBonus: [] });
    answer('u2', 'B');
    answer('u1', 'B');
    vi.advanceTimersByTime(20_000);
    expect(closed()).toMatchObject({ teamScores: { 1: 10, 2: 10, 3: 0, 4: 0 }, winnerCatId: 2 });
  });

  it('keeps round score with the team the player answered for after a switch', () => {
    const { engine, chat, answer, closed } = startRound({ u1: 1, u2: 2 });
    answer('u1', 'B');
    engine.handle(chat('u1', '2'));
    vi.advanceTimersByTime(20_000);

    expect(closed()).toMatchObject({
      teamScores: { 1: 15, 2: 0, 3: 0, 4: 0 },
      winnerCatId: 1,
      topPlayers: [{ userId: 'u1', catId: 1, points: 15 }],
    });
    vi.advanceTimersByTime(4_000 + 6_000);
    expect(engine.snapshot().leaderboard.teams[0]).toEqual({
      catId: 1,
      sessionScore: 15,
      roundsWon: 1,
    });
  });

  it('counts only team members who commented within the window, and wrong answers never lower the round score', () => {
    const { engine, chat, ofType } = setup();
    // Four team 1 members join, then go quiet for longer than the window.
    for (const id of ['a', 'b', 'c', 'd']) engine.handle(chat(id, '1'));
    vi.advanceTimersByTime(181_000);
    engine.handle(chat('b', 'hello')); // b is active again
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });

    engine.handle(chat('a', 'B')); // correct: counts a as active
    engine.handle(chat('c', 'A')); // wrong answer from an inactive team member
    engine.handle(chat('d', 'C')); // wrong answer from an inactive team member
    vi.advanceTimersByTime(20_000);

    // Active: a (answered correctly) and b (chatted) → 15 / √2.
    expect(ofType('round.closed')[0]?.result.teamScores[1]).toBe(10.61);
  });
});

describe('GameEngine fill-in rounds', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** "conmeo" after normalisation: 6 characters, so one typo is allowed. */
  const longAnswer: FillInQuestion = {
    id: 'f1',
    topic: 'animals',
    kind: 'fillIn',
    prompt: 'Fill in one?',
    answer: 'Con mèo',
    aliases: ['Miu'],
  };
  /** "sutu" after normalisation: 4 characters, so no typo is allowed. */
  const shortAnswer: FillInQuestion = {
    id: 'f2',
    topic: 'animals',
    kind: 'fillIn',
    prompt: 'Fill in two?',
    answer: 'Sư tử',
    aliases: [],
  };

  function openFillInRound(question: FillInQuestion = longAnswer) {
    const ctx = setup([question]);
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    return ctx;
  }

  function closeRound(ctx: ReturnType<typeof setup>) {
    vi.advanceTimersByTime(20_000);
    const closed = ctx.ofType('round.closed').at(-1);
    if (!closed) throw new Error('round did not close');
    return closed.result;
  }

  it('opens without choices and tells the stage how many guesses players get', () => {
    const { engine, ofType } = openFillInRound();
    const opened = ofType('round.opened')[0]?.round;
    expect(opened).toMatchObject({ prompt: 'Fill in one?', choices: null, guessLimit: 3 });
    expect(engine.snapshot().round).toEqual(opened);
  });

  it('gives multiple-choice rounds no guess limit', () => {
    const ctx = setup();
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    expect(ctx.ofType('round.opened')[0]?.round.guessLimit).toBeNull();
  });

  it('counts a correct third guess, with the answer shown at reveal', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'con chó', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'con gà', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'CON MÈO 😺', 'Lan'));

    expect(closeRound(ctx)).toMatchObject({
      answer: 'Con mèo',
      correctPlayers: [{ userId: 'u1', nickname: 'Lan', catId: 1, points: 15 }],
    });
  });

  it('ignores a fourth guess', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', 'chó'));
    ctx.engine.handle(ctx.chat('u1', 'gà'));
    ctx.engine.handle(ctx.chat('u1', 'vịt'));
    ctx.engine.handle(ctx.chat('u1', 'con mèo'));

    expect(closeRound(ctx).correctPlayers).toEqual([]);
  });

  it('counts each player once and ignores comments after a correct guess', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u2', '2'));
    ctx.engine.handle(ctx.chat('u2', 'chó'));
    ctx.engine.handle(ctx.chat('u1', 'miu'));
    ctx.engine.handle(ctx.chat('u1', 'con meo'));
    ctx.engine.handle(ctx.chat('u2', 'con mèo'));

    expect(ctx.engine.snapshot().round?.answeredByTeam).toEqual({ 1: 1, 2: 1, 3: 0, 4: 0 });
    // Ordered by the correct guess, not the first guess; the speed bonus follows that order.
    expect(closeRound(ctx).correctPlayers.map((p) => [p.userId, p.points])).toEqual([
      ['u1', 15],
      ['u2', 13],
    ]);
  });

  it('accepts one typo on a long answer', () => {
    const ctx = openFillInRound(longAnswer);
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', 'con meoo'));
    expect(closeRound(ctx).correctPlayers.map((p) => p.userId)).toEqual(['u1']);
  });

  it('rejects one typo on a short answer', () => {
    const ctx = openFillInRound(shortAnswer);
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', 'su tuu'));
    expect(closeRound(ctx)).toMatchObject({ answer: 'Sư tử', correctPlayers: [], winnerCatId: null });
  });

  it('never uses up a guess on team commands or chat commands', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', '3'));
    ctx.engine.handle(ctx.chat('u1', '!diem'));
    ctx.engine.handle(ctx.chat('u1', '!thucdon'));
    ctx.engine.handle(ctx.chat('u1', ' !DIEM '));
    ctx.engine.handle(ctx.chat('u1', '😂😂'));
    expect(ctx.ofType('round.tick')).toHaveLength(0);

    ctx.engine.handle(ctx.chat('u1', 'chó'));
    ctx.engine.handle(ctx.chat('u1', 'gà'));
    ctx.engine.handle(ctx.chat('u1', 'con mèo'));
    expect(closeRound(ctx).correctPlayers).toEqual([
      { userId: 'u1', nickname: 'u1', catId: 3, points: 15 },
    ]);
  });

  it('credits the team the player belonged to when guessing right', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', 'chó'));
    ctx.engine.handle(ctx.chat('u1', '2'));
    ctx.engine.handle(ctx.chat('u1', 'con mèo'));
    ctx.engine.handle(ctx.chat('u1', '3'));

    expect(ctx.engine.snapshot().round?.answeredByTeam).toEqual({ 1: 0, 2: 1, 3: 0, 4: 0 });
    expect(closeRound(ctx).correctPlayers[0]?.catId).toBe(2);
  });

  it('reminds a viewer without a team who guesses, and gives them nothing', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u1', 'con mèo', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '!diem', 'Minh'));
    expect(ctx.ofType('round.tick')).toHaveLength(0);

    expect(closeRound(ctx).correctPlayers).toEqual([]);
    expect(ctx.ofType('team.reminder')).toEqual([
      { type: 'team.reminder', nicknames: ['Lan'], others: 0 },
    ]);
  });

  it('ignores guesses outside the answer window', () => {
    const ctx = openFillInRound();
    ctx.engine.handle(ctx.chat('u2', '2'));
    vi.advanceTimersByTime(20_000);
    ctx.engine.handle(ctx.chat('u2', 'con mèo'));
    expect(ctx.ofType('round.tick')).toHaveLength(0);
    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers).toEqual([]);
  });

  it('keeps a client that applies every event equal to a fresh snapshot', () => {
    const { engine, events, chat } = setup([longAnswer]);
    const initial = engine.snapshot();
    const client = () => events.reduce(applyStageEvent, initial);

    engine.handle(chat('u1', '1'));
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'chó'));
    engine.handle(chat('u1', 'con mèo'));
    expect(client()).toEqual(engine.snapshot());
    vi.advanceTimersByTime(20_000);
    expect(client()).toEqual(engine.snapshot());
  });
});

describe('GameEngine question bank', () => {
  const DAY = 24 * 60 * 60 * 1000;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(50 * DAY);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Plays `rounds` rounds in a fresh session and returns the prompts asked. */
  function playSession(ctx: ReturnType<typeof setup>, rounds: number): string[] {
    ctx.engine.command({ type: 'startSession' });
    for (let i = 0; i < rounds; i += 1) {
      ctx.engine.command({ type: 'nextRound' });
      vi.advanceTimersByTime(24_000);
    }
    return ctx.ofType('round.opened').map((e) => e.round.prompt);
  }

  /** The host ends the session and its summary runs out. */
  function endSession(ctx: ReturnType<typeof setup>) {
    ctx.engine.command({ type: 'endSession' });
    vi.advanceTimersByTime(20_000);
  }

  it('does not repeat a question from an earlier session within the repeat window', () => {
    const first = setup();
    expect(playSession(first, 1)).toEqual(['Question one?']);
    endSession(first);

    vi.advanceTimersByTime(6 * DAY);
    const later = setup(questions, {}, { store: first.store });
    expect(playSession(later, 1)).toEqual(['Question two?']);
  });

  it('offers a question again once the repeat window has passed', () => {
    const first = setup();
    playSession(first, 2);
    endSession(first);

    vi.advanceTimersByTime(7 * DAY);
    const later = setup(questions, {}, { store: first.store });
    expect(playSession(later, 1)).toEqual(['Question one?']);
    expect(later.ofType('admin.warning')).toEqual([]);
  });

  it('falls back to the least recently used question and warns the host', () => {
    const ctx = setup();
    playSession(ctx, 2);
    expect(ctx.ofType('admin.warning')).toEqual([]);

    ctx.engine.command({ type: 'nextRound' });

    expect(ctx.ofType('round.opened').at(-1)?.round.prompt).toBe('Question one?');
    const warnings = ctx.ofType('admin.warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.warning.kind).toBe('questionBankExhausted');
    expect(warnings[0]?.warning.text).not.toBe('');
  });

  it('avoids the previous round topic when another topic is unused', () => {
    const store = openStore(':memory:');
    store.syncQuestions([
      { ...questions[0]!, id: 'a1', prompt: 'Animals one?' },
      { ...questions[0]!, id: 'a2', prompt: 'Animals two?' },
      { ...questions[1]!, id: 'g1', prompt: 'General one?' },
    ]);
    const ctx = setup(questions, {}, { store });
    expect(playSession(ctx, 3)).toEqual(['Animals one?', 'General one?', 'Animals two?']);
  });

  it('plays only the questions of the latest approved files, with their latest text', () => {
    const ctx = setup();
    ctx.store.syncQuestions([{ ...questions[1]!, prompt: 'Question two, edited?' }]);
    expect(playSession(ctx, 3)).toEqual([
      'Question two, edited?',
      'Question two, edited?',
      'Question two, edited?',
    ]);
  });
});

describe('GameEngine !diem', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** u1–u3 on team 1, u4 on team 2; round 1 (answer B) scored u2 15, u1 13, u4 12, u3 0. */
  function afterScoredRound() {
    const ctx = setup();
    for (const [userId, team] of [['u1', '1'], ['u2', '1'], ['u3', '1'], ['u4', '2']] as const) {
      ctx.engine.handle(ctx.chat(userId, team));
    }
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u2', 'B'));
    ctx.engine.handle(ctx.chat('u1', 'B'));
    ctx.engine.handle(ctx.chat('u4', 'B'));
    ctx.engine.handle(ctx.chat('u3', 'A'));
    vi.advanceTimersByTime(20_000);
    return ctx;
  }

  it("shows the player's team, session points and rank within the team", () => {
    const ctx = afterScoredRound();
    ctx.engine.handle(ctx.chat('u1', '!diem', 'Lan'));
    ctx.engine.handle(ctx.chat('u3', '!diem', 'Minh'));
    ctx.engine.handle(ctx.chat('u4', '!diem', 'Hoa'));

    expect(ctx.ofType('player.score')).toEqual([
      { type: 'player.score', userId: 'u1', nickname: 'Lan', catId: 1, points: 13, rank: 2 },
      { type: 'player.score', userId: 'u3', nickname: 'Minh', catId: 1, points: 0, rank: 3 },
      { type: 'player.score', userId: 'u4', nickname: 'Hoa', catId: 2, points: 12, rank: 1 },
    ]);
  });

  it('ignores a repeated !diem within the configured cooldown, per player', () => {
    const ctx = afterScoredRound();
    const scoreFor = () => ctx.ofType('player.score').map((e) => e.userId);
    ctx.engine.handle(ctx.chat('u1', '!diem'));
    vi.advanceTimersByTime(29_999);
    ctx.engine.handle(ctx.chat('u1', '!diem'));
    ctx.engine.handle(ctx.chat('u2', '!diem'));
    expect(scoreFor()).toEqual(['u1', 'u2']);

    vi.advanceTimersByTime(1);
    ctx.engine.handle(ctx.chat('u1', '!diem'));
    expect(scoreFor()).toEqual(['u1', 'u2', 'u1']);
  });

  it('recognises !diem in any case with surrounding spaces, and never as an answer', () => {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', '  !DiEm '));
    expect(ctx.ofType('player.score')).toHaveLength(1);
    expect(ctx.ofType('round.tick')).toHaveLength(0);
    // The player can still answer the round.
    ctx.engine.handle(ctx.chat('u1', 'B'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers.map((p) => p.userId)).toEqual(['u1']);
  });

  it('gives a viewer without a team nothing: no card and no team reminder', () => {
    const ctx = setup();
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', '!diem', 'Lan'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('round.closed')).toHaveLength(1);
    expect(ctx.ofType('player.score')).toHaveLength(0);
    expect(ctx.ofType('team.reminder')).toHaveLength(0);
  });

  it('shows a sanitized nickname on the card', () => {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u1', '!diem', 'badname'));
    expect(ctx.ofType('player.score')[0]?.nickname).not.toContain('badname');
  });
});

describe('GameEngine progression', () => {
  const START = Date.UTC(2026, 11, 22, 3); // Tuesday 22 December 2026, 10:00 in UTC+7
  const thisWeek = '2026-12-21';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Levels come cheap here: 5 × n^1.5 EXP for level n (level 2 at 14.1,
   * level 3 at 26, level 4 at 40).
   */
  const cheapLevels = { levelBase: 5 };
  /** Every session plays question one (answer B), repeated once the bank runs out. */
  const onlyQuestionOne = [questions[0]!];

  /**
   * u1 (Lan) on team 1, u2 (Minh) on team 2, u3 (Hoa) on team 3. Round 1
   * (answer B): u1 answers right after 3 s for 15 points, u2 answers A, team 1
   * wins the round with 15. The host ends the session in intermission.
   */
  function playOneRoundAndEnd(ctx: ReturnType<typeof setup>) {
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.handle(ctx.chat('u3', '3', 'Hoa'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(3_000);
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', 'a', 'Minh'));
    vi.advanceTimersByTime(17_000 + 4_000 + 6_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');
    ctx.engine.command({ type: 'endSession' });
  }

  it('grows cat EXP and levels and player EXP when the session ends', () => {
    const ctx = setup(questions, {}, { progression: cheapLevels });
    playOneRoundAndEnd(ctx);

    // Team 1 scored 15 and won the session: 15 × 1.2 = 18 EXP, past level 2.
    expect(ctx.store.cats()).toEqual([
      { id: 1, name: 'Cat 1', exp: 18, level: 2 },
      { id: 2, name: 'Cat 2', exp: 0, level: 1 },
      { id: 3, name: 'Cat 3', exp: 0, level: 1 },
      { id: 4, name: 'Cat 4', exp: 0, level: 1 },
    ]);
    expect(ctx.store.player('u1')).toMatchObject({ nickname: 'Lan', expTotal: 15, expWeek: 15, expWeekKey: thisWeek });
    expect(ctx.store.player('u2')).toMatchObject({ nickname: 'Minh', expTotal: 0, expWeek: 0 });
  });

  it('shows the level-up on the overlay and the levels in the snapshot', () => {
    const ctx = setup(questions, {}, { progression: cheapLevels });
    const initial = ctx.engine.snapshot();
    expect(initial.cats.map((c) => c.level)).toEqual([1, 1, 1, 1]);

    playOneRoundAndEnd(ctx);

    expect(ctx.ofType('cat.levelup')).toEqual([{ type: 'cat.levelup', catId: 1, level: 2, outfitId: 'outfit-a' }]);
    expect(ctx.engine.snapshot().cats.map((c) => c.level)).toEqual([2, 1, 1, 1]);
    // The session result names the EXP and the level-ups too, so the summary survives a reconnect.
    expect(ctx.engine.snapshot().sessionResult).toMatchObject({
      catExpGained: { 1: 18, 2: 0, 3: 0, 4: 0 },
      levelUps: [{ catId: 1, level: 2, outfitId: 'outfit-a' }],
    });
    const order = ctx.events.map((e) => e.type).filter((t) => t === 'session.result' || t === 'cat.levelup');
    expect(order).toEqual(['session.result', 'cat.levelup']);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('shows each cat EXP and the EXP its level and next level start at, updated at End', () => {
    const ctx = setup(questions, {}, { progression: cheapLevels });
    const initial = ctx.engine.snapshot();
    const progress = (snap: GameSnapshot) =>
      snap.cats.map((c) => [c.id, c.exp, c.level, c.levelStartExp, c.nextLevelExp]);
    // Level 2 starts at 5 × 2^1.5 = 14.1 EXP, so at 15 whole EXP; level 3 at 26.
    expect(progress(initial)).toEqual([
      [1, 0, 1, 0, 15],
      [2, 0, 1, 0, 15],
      [3, 0, 1, 0, 15],
      [4, 0, 1, 0, 15],
    ]);

    playOneRoundAndEnd(ctx);

    expect(progress(ctx.engine.snapshot())).toEqual([
      [1, 18, 2, 15, 26],
      [2, 0, 1, 0, 15],
      [3, 0, 1, 0, 15],
      [4, 0, 1, 0, 15],
    ]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('emits one level-up with the final level for a cat that gains several levels', () => {
    const ctx = setup(questions, {}, { progression: { levelBase: 1 } });
    playOneRoundAndEnd(ctx);
    // 18 EXP with 1 × n^1.5: level 6 needs 14.7, level 7 needs 18.5.
    expect(ctx.ofType('cat.levelup')).toEqual([{ type: 'cat.levelup', catId: 1, level: 6, outfitId: 'outfit-b' }]);
  });

  it('keeps EXP and levels across sessions and restarts', () => {
    const first = setup(onlyQuestionOne, {}, { progression: cheapLevels });
    playOneRoundAndEnd(first);
    vi.advanceTimersByTime(20_000);

    // Core restarts on the same database: the snapshot shows the stored levels.
    const later = setup(onlyQuestionOne, {}, { store: first.store, progression: cheapLevels });
    expect(later.engine.snapshot().cats.map((c) => c.level)).toEqual([2, 1, 1, 1]);
    playOneRoundAndEnd(later);

    expect(later.store.cats()[0]).toEqual({ id: 1, name: 'Cat 1', exp: 36, level: 3 });
    expect(later.ofType('cat.levelup')).toEqual([{ type: 'cat.levelup', catId: 1, level: 3, outfitId: null }]);
    expect(later.store.player('u1')).toMatchObject({ expTotal: 30, expWeek: 30 });
  });

  /** The shipped curve, 70 × n^1.55: level 2 at 205 EXP, level 4 at 601, level 7 at 1429. */
  const shippedLevels = { levelBase: 70, levelExponent: 1.55 };

  /**
   * A database whose cats already have the given lifetime EXP, stored with a
   * stale level 1 (as rows written under an older level curve would be).
   */
  function storeWithCatExp(exp: Record<1 | 2 | 3 | 4, number>): Store {
    const store = openStore(':memory:');
    store.syncQuestions(onlyQuestionOne);
    store.loadCats(cats);
    const sessionId = store.startSession(START - 60_000);
    store.saveSession(
      { sessionId, rounds: [], discardedRounds: [], memberships: [], players: [] },
      {
        endedAt: START - 30_000,
        winnerCatIds: [],
        cats: cats.map(({ id }) => ({ id, exp: exp[id], level: 1 })),
        playerExp: [],
        weekKey: thisWeek,
      },
    );
    return store;
  }

  const looks = (snap: GameSnapshot) => snap.cats.map((c) => [c.id, c.level, c.outfitId]);

  it.each([
    [{ 1: 204, 2: 205, 3: 600, 4: 601 }, [[1, 1, 'default'], [2, 2, 'outfit-a'], [3, 3, 'outfit-a'], [4, 4, 'outfit-b']]],
    [{ 1: 1428, 2: 1429, 3: 5_000, 4: 0 }, [[1, 6, 'outfit-b'], [2, 7, 'outfit-c'], [3, 15, 'outfit-c'], [4, 1, 'default']]],
  ] as const)('dresses each cat in the outfit its level unlocks from its stored EXP %o', (exp, expected) => {
    const store = storeWithCatExp(exp);
    const ctx = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    expect(looks(ctx.engine.snapshot())).toEqual(expected);

    // Core restarts on the same database: the same levels and outfits, nothing else stored.
    const later = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    expect(looks(later.engine.snapshot())).toEqual(expected);
  });

  it('dresses a cat in its new outfit once a session takes it across level 2, and keeps it after a restart', () => {
    // Cat 1 is 18 EXP short of level 2 (205); team 1 wins one round for 15 × 1.2 = 18 EXP.
    const store = storeWithCatExp({ 1: 187, 2: 590, 3: 0, 4: 0 });
    const ctx = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    const initial = ctx.engine.snapshot();
    expect(looks(initial)).toEqual([[1, 1, 'default'], [2, 3, 'outfit-a'], [3, 1, 'default'], [4, 1, 'default']]);

    playOneRoundAndEnd(ctx);

    expect(looks(ctx.engine.snapshot())).toEqual([[1, 2, 'outfit-a'], [2, 3, 'outfit-a'], [3, 1, 'default'], [4, 1, 'default']]);
    expect(ctx.ofType('cat.outfit')).toEqual([{ type: 'cat.outfit', catId: 1, outfitId: 'outfit-a' }]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());

    // Back to idle after the summary: cat 1 plays its clips in the new outfit.
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('cat.play').filter((e) => e.catId === 1).at(-1)).toEqual({
      type: 'cat.play',
      catId: 1,
      state: 'idle',
      outfitId: 'outfit-a',
      itemId: null,
    });

    const later = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    expect(looks(later.engine.snapshot())).toEqual([[1, 2, 'outfit-a'], [2, 3, 'outfit-a'], [3, 1, 'default'], [4, 1, 'default']]);
  });

  it('announces a level-up that unlocks an outfit, then dresses the cat in it', () => {
    // Cat 1 is 18 EXP short of level 2 (205), unlocking outfit A; cat 2 is 13 short of level 3 (385), which unlocks nothing.
    const store = storeWithCatExp({ 1: 187, 2: 372, 3: 0, 4: 0 });
    const ctx = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    const initial = ctx.engine.snapshot();
    // Team 1 and team 2 both answer right after 3 s, so each cat gains at least 15 cat EXP.
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(3_000);
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', 'B', 'Minh'));
    vi.advanceTimersByTime(17_000 + 4_000 + 6_000);
    const from = ctx.events.length;
    ctx.engine.command({ type: 'endSession' });

    const ending = ctx.events.slice(from).filter((e) => ['cats.updated', 'cat.levelup', 'cat.outfit'].includes(e.type));
    expect(ending.map((e) => e.type)).toEqual(['cats.updated', 'cat.levelup', 'cat.levelup', 'cat.outfit']);
    // The cats arrive at their new level still in the outfit they wore.
    expect(ctx.ofType('cats.updated')[0]?.cats.map((c) => [c.level, c.outfitId])).toEqual([
      [2, 'default'],
      [3, 'outfit-a'],
      [1, 'default'],
      [1, 'default'],
    ]);
    expect(ctx.ofType('cat.levelup')).toEqual([
      { type: 'cat.levelup', catId: 1, level: 2, outfitId: 'outfit-a' },
      { type: 'cat.levelup', catId: 2, level: 3, outfitId: null },
    ]);
    expect(ctx.ofType('cat.outfit')).toEqual([{ type: 'cat.outfit', catId: 1, outfitId: 'outfit-a' }]);
    expect(ctx.engine.snapshot().sessionResult?.levelUps).toEqual([
      { catId: 1, level: 2, outfitId: 'outfit-a' },
      { catId: 2, level: 3, outfitId: null },
    ]);
    expect(looks(ctx.engine.snapshot())).toEqual([[1, 2, 'outfit-a'], [2, 3, 'outfit-a'], [3, 1, 'default'], [4, 1, 'default']]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('does not count a stored level from an older curve as a level-up', () => {
    // Stored at level 1 but 300 EXP is level 2 on the shipped curve: no level-up at End for it.
    const store = storeWithCatExp({ 1: 0, 2: 300, 3: 0, 4: 0 });
    const ctx = setup(onlyQuestionOne, {}, { store, progression: shippedLevels });
    playOneRoundAndEnd(ctx);
    expect(ctx.ofType('cat.levelup')).toEqual([]);
  });

  it('writes the session, its rounds, answers and memberships at End', () => {
    const ctx = setup(questions, {}, { progression: cheapLevels });
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.handle(ctx.chat('u2', '4', 'Minh'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(3_000);
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(1_000);
    ctx.engine.handle(ctx.chat('u2', 'c', 'Minh'));
    vi.advanceTimersByTime(26_000);
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(30_000);
    ctx.engine.command({ type: 'endSession' });

    expect(ctx.store.sessionHistory(1)).toEqual({
      id: 1,
      startedAt: START,
      endedAt: START + 60_000,
      winnerCatIds: [1],
      rounds: [
        {
          number: 1,
          questionId: 'q1',
          openedAt: START,
          closedAt: START + 20_000,
          winnerCatId: 1,
          teamScores: { 1: 15, 2: 0, 3: 0, 4: 0 },
          discarded: false,
          answers: [
            { userId: 'u1', catId: 1, text: 'B', correct: true, points: 15, latencyMs: 3_000 },
            { userId: 'u2', catId: 4, text: 'c', correct: false, points: 0, latencyMs: 4_000 },
          ],
        },
        {
          number: 2,
          questionId: 'q2',
          openedAt: START + 30_000,
          closedAt: START + 50_000,
          winnerCatId: null,
          teamScores: { 1: 0, 2: 0, 3: 0, 4: 0 },
          discarded: false,
          answers: [],
        },
      ],
      memberships: [
        { userId: 'u1', catId: 1, switches: 0, joinedAt: START },
        { userId: 'u2', catId: 4, switches: 1, joinedAt: START },
      ],
    });
  });

  it('stores shared session winners', () => {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u2', '2'));
    ctx.engine.command({ type: 'startSession' });
    // As in the end-session test: teams 1 and 2 finish on 28 with one round won each.
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'B'));
    ctx.engine.handle(ctx.chat('u2', 'B'));
    vi.advanceTimersByTime(30_000);
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u2', 'D'));
    ctx.engine.handle(ctx.chat('u1', 'D'));
    vi.advanceTimersByTime(30_000);
    ctx.engine.command({ type: 'endSession' });

    expect(ctx.store.sessionHistory(1)?.winnerCatIds).toEqual([1, 2]);
    // Both winners get the bonus: 28 × 1.2 = 33.6 → 34.
    expect(ctx.store.cats().map((c) => c.exp)).toEqual([34, 34, 0, 0]);
  });

  it('marks a round discarded by End and gives it no answers, points or EXP', () => {
    const ctx = setup(questions, {}, { progression: cheapLevels });
    playOneRoundAndEnd(ctx);
    vi.advanceTimersByTime(20_000);

    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u2', 'B', 'Minh'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.engine.snapshot().session.state).toBe('reveal');
    ctx.engine.command({ type: 'endSession' });

    const session = ctx.store.sessionHistory(2);
    expect(session?.rounds).toMatchObject([{ number: 1, discarded: true, answers: [] }]);
    expect(session?.winnerCatIds).toEqual([]);
    expect(ctx.store.cats().map((c) => c.exp)).toEqual([18, 0, 0, 0]);
    expect(ctx.store.player('u2')).toMatchObject({ expTotal: 0 });
  });

  it('knows players by user id across sessions, updating nickname and last seen', () => {
    const first = setup(onlyQuestionOne);
    playOneRoundAndEnd(first);
    expect(first.store.player('u1')).toMatchObject({
      nickname: 'Lan',
      firstSeen: START,
      lastSeen: START + 3_000,
    });
    vi.advanceTimersByTime(20_000 + 60_000);

    const second = START + 30_000 + 20_000 + 60_000;
    first.engine.handle(first.chat('u1', '1', 'Lan Anh'));
    first.engine.command({ type: 'startSession' });
    first.engine.command({ type: 'nextRound' });
    first.engine.handle(first.chat('u1', 'B', 'Lan Anh'));
    vi.advanceTimersByTime(30_000);
    first.engine.command({ type: 'endSession' });

    expect(first.store.player('u1')).toEqual({
      userId: 'u1',
      nickname: 'Lan Anh',
      expTotal: 30,
      expWeek: 30,
      expWeekKey: thisWeek,
      firstSeen: START,
      lastSeen: second,
    });
  });

  it('counts a session spanning Monday midnight in the week it started, then starts the new week over', () => {
    // Sunday 27 December 2026, 23:59:45 in UTC+7; the session ends 30 s later, on Monday.
    vi.setSystemTime(Date.UTC(2026, 11, 27, 16, 59, 45));
    const ctx = setup(onlyQuestionOne);
    playOneRoundAndEnd(ctx);
    expect(ctx.store.sessionHistory(1)?.endedAt).toBe(Date.UTC(2026, 11, 27, 17, 0, 15));
    expect(ctx.store.player('u1')).toMatchObject({ expTotal: 15, expWeek: 15, expWeekKey: thisWeek });
    vi.advanceTimersByTime(20_000);

    playOneRoundAndEnd(ctx);
    expect(ctx.store.player('u1')).toMatchObject({ expTotal: 30, expWeek: 15, expWeekKey: '2026-12-28' });
  });

  it('never lets gifts or likes change a score or EXP', () => {
    const ctx = setup();
    const gift = (userId: string): Extract<LiveEvent, { type: 'gift' }> => ({
      type: 'gift',
      userId,
      nickname: userId,
      giftId: 5655,
      giftName: 'Rose',
      diamonds: 1,
      repeatCount: 99,
      streakEnded: true,
      ts: 0,
    });
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.handle(ctx.chat('u2', '2'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(gift('u2'));
    ctx.engine.handle({ type: 'like', userId: 'u2', count: 500, ts: 0 });
    ctx.engine.handle(ctx.chat('u1', 'B'));
    ctx.engine.handle(gift('u1'));
    vi.advanceTimersByTime(20_000);
    ctx.engine.handle(gift('u2'));
    ctx.engine.handle({ ...gift('u1'), diamonds: 34999, repeatCount: 1 });
    vi.advanceTimersByTime(10_000);
    ctx.engine.handle({ type: 'like', userId: 'u2', count: 500, ts: 0 });
    ctx.engine.command({ type: 'endSession' });
    ctx.engine.handle(gift('u2'));

    expect(ctx.ofType('round.closed')[0]?.result.teamScores).toEqual({ 1: 15, 2: 0, 3: 0, 4: 0 });
    expect(ctx.engine.snapshot().sessionResult?.teams.map((t) => [t.catId, t.sessionScore])).toEqual([
      [1, 15],
      [2, 0],
      [3, 0],
      [4, 0],
    ]);
    expect(ctx.store.cats().map((c) => c.exp)).toEqual([18, 0, 0, 0]);
    expect(ctx.store.player('u1')).toMatchObject({ expTotal: 15, expWeek: 15 });
    expect(ctx.store.player('u2')).toMatchObject({ expTotal: 0, expWeek: 0 });
    expect(ctx.store.gifts()).toHaveLength(5);
  });
});

describe('GameEngine head keepers', () => {
  // Sunday 27 December 2026, 22:00 in UTC+7: two hours before the week ends.
  const SUNDAY_NIGHT = Date.UTC(2026, 11, 27, 15);
  const noKeepers = { 1: null, 2: null, 3: null, 4: null };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SUNDAY_NIGHT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * u1 (nickname "badname") and u2 on team 1, u3 on team 2. One round (answer
   * B): u1 and u3 answer right, u2 wrong; the host ends in intermission, before
   * any checkpoint (every 3 rounds) has stored the round.
   */
  function playOneRoundAndEnd(ctx: ReturnType<typeof setup>) {
    ctx.engine.handle(ctx.chat('u1', '1', 'badname'));
    ctx.engine.handle(ctx.chat('u2', '1', 'Minh'));
    ctx.engine.handle(ctx.chat('u3', '2', 'Hoa'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(2_000);
    ctx.engine.handle(ctx.chat('u1', 'B', 'badname'));
    ctx.engine.handle(ctx.chat('u2', 'A', 'Minh'));
    ctx.engine.handle(ctx.chat('u3', 'b', 'Hoa'));
    vi.advanceTimersByTime(18_000 + 4_000 + 6_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');
    ctx.engine.command({ type: 'endSession' });
  }

  it('has no head keepers before anyone answered correctly this week', () => {
    const { engine } = setup();
    expect(engine.snapshot().headKeepers).toEqual(noKeepers);
  });

  it("shows the ended session's correct answers in the summary, sanitized, though no checkpoint stored them", () => {
    const ctx = setup();
    const initial = ctx.engine.snapshot();
    playOneRoundAndEnd(ctx);

    expect(ctx.engine.snapshot().session.state).toBe('summary');
    expect(ctx.engine.snapshot().headKeepers).toEqual({
      1: { userId: 'u1', nickname: '*******', correctAnswers: 1 },
      2: { userId: 'u3', nickname: 'Hoa', correctAnswers: 1 },
      3: null,
      4: null,
    });
    // Clients following the events see the same head keepers.
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('reads the head keepers stored by earlier sessions when core starts', () => {
    const first = setup();
    playOneRoundAndEnd(first);

    const restarted = setup(questions, {}, { store: first.store });
    expect(restarted.engine.snapshot().headKeepers[2]).toEqual({ userId: 'u3', nickname: 'Hoa', correctAnswers: 1 });
  });

  it('refreshes on returning to idle, so a new week starts with none', () => {
    const ctx = setup();
    const initial = ctx.engine.snapshot();
    playOneRoundAndEnd(ctx);
    expect(ctx.engine.snapshot().headKeepers[1]).not.toBeNull();

    // The summary ends after Monday 00:00 UTC+7: a new week.
    vi.setSystemTime(SUNDAY_NIGHT + 2 * 60 * 60_000);
    vi.advanceTimersByTime(20_000);
    expect(ctx.engine.snapshot().session.state).toBe('idle');
    expect(ctx.engine.snapshot().headKeepers).toEqual(noKeepers);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('counts a fill-in question once per player: the first correct guess', () => {
    const fillIn: FillInQuestion = {
      id: 'f1',
      topic: 'animals',
      kind: 'fillIn',
      prompt: 'Fill in one?',
      answer: 'Con mèo',
      aliases: ['Miu'],
    };
    const ctx = setup([fillIn]);
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    vi.advanceTimersByTime(2_000);
    ctx.engine.handle(ctx.chat('u1', 'con chó', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'con mèo', 'Lan'));
    ctx.engine.handle(ctx.chat('u1', 'miu', 'Lan'));
    vi.advanceTimersByTime(18_000 + 4_000 + 6_000);
    ctx.engine.command({ type: 'endSession' });

    expect(ctx.engine.snapshot().session.state).toBe('summary');
    expect(ctx.engine.snapshot().headKeepers[1]).toEqual({ userId: 'u1', nickname: 'Lan', correctAnswers: 1 });
  });

  it('refreshes on entering the lobby', () => {
    const ctx = setup();
    playOneRoundAndEnd(ctx);
    vi.advanceTimersByTime(20_000);
    expect(ctx.engine.snapshot().headKeepers[1]).not.toBeNull();

    vi.setSystemTime(SUNDAY_NIGHT + 3 * 60 * 60_000);
    ctx.engine.command({ type: 'startSession' });
    expect(ctx.engine.snapshot().session.state).toBe('lobby');
    expect(ctx.engine.snapshot().headKeepers).toEqual(noKeepers);
  });
});

describe('GameEngine gifts', () => {
  const NOW = 1_000_000;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const gift = (userId: string, overrides: Partial<Extract<LiveEvent, { type: 'gift' }>> = {}): LiveEvent => ({
    type: 'gift',
    userId,
    nickname: userId,
    giftId: 5655,
    giftName: 'Rose',
    diamonds: 1,
    repeatCount: 3,
    streakEnded: true,
    ts: 0,
    ...overrides,
  });

  const kibble = { id: 'food-kibble', category: 'food', tier: 1, name: 'hạt khô' };

  it('handles a gift streak only once it has ended', () => {
    const { engine, chat, ofType, store } = setup();
    engine.handle(chat('u1', '2', 'Lan'));
    engine.handle(gift('u1', { repeatCount: 1, streakEnded: false }));
    engine.handle(gift('u1', { repeatCount: 2, streakEnded: false }));
    expect(ofType('gift.received')).toEqual([]);
    expect(store.gifts()).toEqual([]);

    engine.handle(gift('u1', { repeatCount: 3, streakEnded: true }));
    expect(ofType('gift.received')).toHaveLength(1);
    expect(store.gifts()).toEqual([expect.objectContaining({ repeatCount: 3 })]);
  });

  it("turns a team member's gift into an item for their cat, stores it and thanks them", () => {
    const { engine, chat, ofType, store } = setup();
    engine.handle(chat('u1', '2', 'badname'));
    engine.command({ type: 'startSession' });
    engine.handle(gift('u1', { nickname: 'badname' }));

    expect(ofType('gift.received')).toEqual([
      { type: 'gift.received', userId: 'u1', nickname: '*******', catId: 2, item: kibble },
    ]);
    expect(store.gifts()).toEqual([
      {
        id: 1,
        sessionId: 1,
        userId: 'u1',
        giftName: 'Rose',
        giftId: 5655,
        repeatCount: 3,
        diamonds: 1,
        catId: 2,
        itemId: 'food-kibble',
        createdAt: NOW,
      },
    ]);
  });

  it('thanks a viewer without a team and reminds them to join, but gives no cat an item', () => {
    const { engine, ofType, store } = setup();
    engine.command({ type: 'startSession' });
    engine.handle(gift('u9', { diamonds: 5000, repeatCount: 1 }));

    expect(ofType('gift.received')).toEqual([
      { type: 'gift.received', userId: 'u9', nickname: 'u9', catId: null, item: null },
    ]);
    expect(store.gifts()).toEqual([
      expect.objectContaining({ sessionId: 1, userId: 'u9', diamonds: 5000, catId: null, itemId: null }),
    ]);
    expect(engine.snapshot().teams.every((t) => t.members === 0)).toBe(true);
  });

  it('stores a gift sent outside a session without a session', () => {
    const { engine, chat, store } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(gift('u1'));
    expect(store.gifts()).toEqual([expect.objectContaining({ sessionId: null, catId: 1, itemId: 'food-kibble' })]);
  });

  it('stores and thanks gifts during summary, with the ended session', () => {
    const { engine, chat, ofType, store } = setup();
    engine.handle(chat('u1', '3'));
    engine.command({ type: 'startSession' });
    engine.command({ type: 'endSession' });
    expect(engine.snapshot().session.state).toBe('summary');

    engine.handle(gift('u1'));
    engine.handle(gift('u2'));

    expect(ofType('gift.received').map((e) => [e.userId, e.catId, e.item?.id ?? null])).toEqual([
      ['u1', 3, 'food-kibble'],
      ['u2', null, null],
    ]);
    expect(store.gifts().map((g) => [g.sessionId, g.catId])).toEqual([
      [1, 3],
      [1, null],
    ]);
  });

  it('gives the giver the item of the team they belong to when the streak ends', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u1', '4'));
    engine.handle(gift('u1'));
    expect(ofType('gift.received')[0]?.catId).toBe(4);
  });

  it('rotates room events across large gifts, whoever sends them', () => {
    const { engine, chat, ofType } = setup();
    engine.handle(chat('u1', '1'));
    engine.handle(chat('u2', '2'));
    engine.handle(gift('u1', { giftId: 1, giftName: 'Lion', diamonds: 29999, repeatCount: 1 }));
    engine.handle(gift('u2', { diamonds: 1, repeatCount: 3000 }));
    engine.handle(gift('u1', { giftId: 1, giftName: 'Lion', diamonds: 29999, repeatCount: 1 }));
    engine.handle(gift('u1', { giftId: 1, giftName: 'Lion', diamonds: 29999, repeatCount: 1 }));

    expect(ofType('gift.received').map((e) => e.item?.name)).toEqual([
      'Mưa cá',
      'Tiệc buffet',
      'Disco',
      'Mưa cá',
    ]);
  });

  it('keeps a client that applies every event equal to a fresh snapshot', () => {
    const { engine, chat, events } = setup();
    const initial = engine.snapshot();
    engine.handle(chat('u1', '1'));
    engine.handle(gift('u1'));
    engine.handle(gift('u2'));
    expect(events.reduce(applyStageEvent, initial)).toEqual(engine.snapshot());
  });
});

describe('GameEngine care actions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Shipped gifts: a Rose is food, a Finger Heart a toy, a TikTok a grooming; 3,000 diamonds is a room event. */
  const GIFTS = {
    food: { giftId: 5655, giftName: 'Rose', diamonds: 1 },
    toy: { giftId: 5487, giftName: 'Finger Heart', diamonds: 5 },
    grooming: { giftId: 5269, giftName: 'TikTok', diamonds: 1 },
    roomEvent: { giftId: 1, giftName: 'Lion', diamonds: 29999 },
  } as const;

  /** An engine with each listed viewer in their team, and a way for them to send a finished gift. */
  function withTeams(teams: Record<string, 1 | 2 | 3 | 4>) {
    const ctx = setup();
    for (const [userId, catId] of Object.entries(teams)) ctx.engine.handle(ctx.chat(userId, String(catId)));
    const send = (userId: string, kind: keyof typeof GIFTS) =>
      ctx.engine.handle({
        type: 'gift',
        userId,
        nickname: userId,
        ...GIFTS[kind],
        repeatCount: 1,
        streakEnded: true,
        ts: 0,
      });
    /** The clips one cat was told to play, in order. */
    const playsOf = (catId: number) => ctx.ofType('cat.play').filter((e) => e.catId === catId).map((e) => e.state);
    return { ...ctx, send, playsOf };
  }

  it("makes the giver's cat eat its item for the configured action length, then return to idle", () => {
    const { engine, send, ofType } = withTeams({ u1: 2 });
    send('u1', 'food');

    expect(ofType('cat.play')).toEqual([
      { type: 'cat.play', catId: 2, state: 'eat', outfitId: 'default', itemId: 'food-kibble' },
    ]);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'eat', 3: 'idle', 4: 'idle' });
    expect(engine.snapshot().catItems).toEqual({ 1: null, 2: 'food-kibble', 3: null, 4: null });

    vi.advanceTimersByTime(3_999);
    expect(engine.snapshot().catPlay[2]).toBe('eat');
    expect(engine.snapshot().catItems[2]).toBe('food-kibble');
    vi.advanceTimersByTime(1);
    expect(engine.snapshot().catPlay[2]).toBe('idle');
    expect(engine.snapshot().catItems[2]).toBeNull();
    expect(ofType('cat.play').at(-1)).toEqual({
      type: 'cat.play',
      catId: 2,
      state: 'idle',
      outfitId: 'default',
      itemId: null,
    });
  });

  it("plays each queued care action with its own item, an unknown gift's with the food item of its tier", () => {
    const { engine, send, ofType } = withTeams({ u1: 3 });
    send('u1', 'toy');
    // An unknown gift streak of 150 diamonds falls in the third tier band: salmon.
    engine.handle({
      type: 'gift',
      userId: 'u1',
      nickname: 'u1',
      giftId: 99_999,
      giftName: 'Mystery',
      diamonds: 50,
      repeatCount: 3,
      streakEnded: true,
      ts: 0,
    });
    send('u1', 'grooming');
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catItems[3]).toBe('food-salmon');
    vi.advanceTimersByTime(8_000);

    expect(ofType('cat.play').map((e) => [e.state, e.itemId])).toEqual([
      ['play', 'toy-yarn'],
      ['eat', 'food-salmon'],
      ['groom', 'grooming-petting'],
      ['idle', null],
    ]);
  });

  it("makes the cats dance with the room event's item, and shows game states without one", () => {
    const { engine, chat, send, ofType } = withTeams({ u1: 1, u2: 2 });
    send('u2', 'roomEvent');
    expect(engine.snapshot().catItems).toEqual({
      1: 'room-fish-rain',
      2: 'room-fish-rain',
      3: 'room-fish-rain',
      4: 'room-fish-rain',
    });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catItems).toEqual({ 1: null, 2: null, 3: null, 4: null });

    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(24_000);
    expect(engine.snapshot().session.state).toBe('celebrate');
    expect(ofType('cat.play').slice(-4).map((e) => [e.catId, e.state, e.itemId])).toEqual([
      [1, 'dance', null],
      [2, 'sad', null],
      [3, 'sad', null],
      [4, 'sad', null],
    ]);
  });

  it('plays a care action cut short by the celebration again with its item', () => {
    const { engine, chat, send } = withTeams({ u1: 1 });
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(23_000);
    send('u1', 'toy');
    vi.advanceTimersByTime(1_000);
    expect(engine.snapshot().catItems[1]).toBeNull();
    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(engine.snapshot().catPlay[1]).toBe('play');
    expect(engine.snapshot().catItems[1]).toBe('toy-yarn');
  });

  it('gives no cat a care action for a gift from a viewer without a team, room events included', () => {
    const { engine, send, ofType } = withTeams({});
    send('u9', 'food');
    send('u9', 'roomEvent');
    expect(ofType('gift.received')).toHaveLength(2);
    expect(ofType('cat.play')).toEqual([]);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('plays a cat\'s care actions one at a time in the order the gifts ended, each for the action length', () => {
    const { engine, send, playsOf } = withTeams({ u1: 1, u2: 1 });
    send('u1', 'toy');
    send('u2', 'grooming');
    send('u1', 'food');
    expect(playsOf(1)).toEqual(['play']);

    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['play', 'groom']);
    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['play', 'groom', 'eat']);
    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['play', 'groom', 'eat', 'idle']);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('plays each cat\'s care actions side by side, from its own queue', () => {
    const { send, playsOf } = withTeams({ u1: 1, u3: 3 });
    send('u1', 'food');
    vi.advanceTimersByTime(1_000);
    send('u3', 'toy');
    expect(playsOf(1)).toEqual(['eat']);
    expect(playsOf(3)).toEqual(['play']);

    vi.advanceTimersByTime(3_000);
    expect(playsOf(1)).toEqual(['eat', 'idle']);
    expect(playsOf(3)).toEqual(['play']);
    vi.advanceTimersByTime(1_000);
    expect(playsOf(3)).toEqual(['play', 'idle']);
  });

  it('keeps at most five care actions waiting per cat; a gift beyond that is still stored and thanked', () => {
    const { engine, send, ofType, store } = withTeams({ u1: 4, u2: 2 });
    for (let i = 0; i < 8; i += 1) send('u1', 'food');
    send('u2', 'food');

    expect(ofType('gift.received')).toHaveLength(9);
    expect(store.gifts()).toHaveLength(9);
    expect(store.gifts().filter((g) => g.catId === 4)).toHaveLength(8);
    // One eating now and five waiting: six care actions of 4 s each; the other two gifts add none.
    vi.advanceTimersByTime(23_999);
    expect(engine.snapshot().catPlay[4]).toBe('eat');
    vi.advanceTimersByTime(1);
    expect(engine.snapshot().catPlay[4]).toBe('idle');
    // Another cat's queue is its own.
    expect(engine.snapshot().catPlay[2]).toBe('idle');
  });

  it('plays care actions in the lobby, while answering, at reveal and in intermission', () => {
    const { engine, send, playsOf } = withTeams({ u1: 1 });
    engine.command({ type: 'startSession' });
    const eatsIn = (state: string) => {
      expect(engine.snapshot().session.state).toBe(state);
      send('u1', 'food');
      expect(engine.snapshot().catPlay[1]).toBe('eat');
      vi.advanceTimersByTime(4_000);
      expect(engine.snapshot().catPlay[1]).toBe('idle');
    };

    eatsIn('lobby');
    engine.command({ type: 'nextRound' });
    eatsIn('answering');
    vi.advanceTimersByTime(16_000);
    eatsIn('reveal');
    // Nobody answered, so the round skips the celebration.
    eatsIn('intermission');
    expect(playsOf(1)).toEqual(['eat', 'idle', 'eat', 'idle', 'eat', 'idle', 'eat', 'idle']);
  });

  it('holds care actions through the celebration, then plays them, the one cut short again in full', () => {
    const { engine, chat, send, playsOf } = withTeams({ u1: 1 });
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(22_000);
    send('u1', 'food');
    expect(playsOf(1)).toEqual(['eat']);

    // The round winner dances at once; the meal waits.
    vi.advanceTimersByTime(2_000);
    expect(engine.snapshot().session.state).toBe('celebrate');
    expect(playsOf(1)).toEqual(['eat', 'dance']);
    send('u1', 'toy');
    vi.advanceTimersByTime(5_999);
    expect(playsOf(1)).toEqual(['eat', 'dance']);

    vi.advanceTimersByTime(1);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(playsOf(1)).toEqual(['eat', 'dance', 'eat']);
    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['eat', 'dance', 'eat', 'play']);
    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['eat', 'dance', 'eat', 'play', 'idle']);
  });

  it('holds care actions through the summary and its level-up clips, then plays them once back in idle', () => {
    const { engine, send, playsOf } = withTeams({ u1: 1 });
    engine.command({ type: 'startSession' });
    send('u1', 'food');
    vi.advanceTimersByTime(1_000);
    engine.command({ type: 'endSession' });
    expect(engine.snapshot().session.state).toBe('summary');
    // No team scored, so every cat shows idle through the summary.
    expect(playsOf(1)).toEqual(['eat', 'idle']);
    send('u1', 'grooming');
    vi.advanceTimersByTime(19_999);
    expect(playsOf(1)).toEqual(['eat', 'idle']);

    vi.advanceTimersByTime(1);
    expect(engine.snapshot().session.state).toBe('idle');
    expect(playsOf(1)).toEqual(['eat', 'idle', 'eat']);
    vi.advanceTimersByTime(8_000);
    expect(playsOf(1)).toEqual(['eat', 'idle', 'eat', 'groom', 'idle']);
  });

  it('makes all four cats dance together for a room event, ahead of the care actions waiting', () => {
    const { engine, send, playsOf } = withTeams({ u1: 1, u2: 2 });
    send('u1', 'food');
    send('u1', 'toy');
    vi.advanceTimersByTime(1_000);
    send('u2', 'roomEvent');
    // The cats wait for cat 1 to finish eating, so that they dance together.
    expect(engine.snapshot().catPlay).toEqual({ 1: 'eat', 2: 'idle', 3: 'idle', 4: 'idle' });

    vi.advanceTimersByTime(3_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'dance', 3: 'dance', 4: 'dance' });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'play', 2: 'idle', 3: 'idle', 4: 'idle' });
    vi.advanceTimersByTime(4_000);
    expect(playsOf(1)).toEqual(['eat', 'dance', 'play', 'idle']);
    for (const catId of [2, 3, 4]) expect(playsOf(catId)).toEqual(['dance', 'idle']);
  });

  it('announces the room event with its effect when the four cats start dancing, for the action length', () => {
    const { engine, send, ofType } = withTeams({ u1: 1, u2: 2 });
    send('u1', 'food');
    vi.advanceTimersByTime(1_000);
    send('u2', 'roomEvent');
    // Cat 1 is still eating: nothing is announced until all four dance.
    expect(ofType('roomEvent.started')).toEqual([]);
    expect(engine.snapshot().roomEvent).toBeNull();

    vi.advanceTimersByTime(3_000);
    const startedAt = Date.now();
    const roomEvent = { id: 1, itemId: 'room-fish-rain', effect: 'fishRain', startedAt, endsAt: startedAt + 4_000 };
    expect(ofType('roomEvent.started')).toEqual([{ type: 'roomEvent.started', roomEvent }]);
    expect(engine.snapshot().roomEvent).toEqual(roomEvent);

    vi.advanceTimersByTime(3_999);
    expect(ofType('roomEvent.ended')).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ofType('roomEvent.ended')).toEqual([{ type: 'roomEvent.ended', id: 1 }]);
    expect(engine.snapshot().roomEvent).toBeNull();
  });

  it("announces each room event with its own item's effect, one after another", () => {
    const { send, ofType } = withTeams({ u1: 1 });
    send('u1', 'roomEvent');
    send('u1', 'roomEvent');
    send('u1', 'roomEvent');
    vi.advanceTimersByTime(12_000);

    expect(ofType('roomEvent.started').map((e) => [e.roomEvent.id, e.roomEvent.itemId, e.roomEvent.effect])).toEqual([
      [1, 'room-fish-rain', 'fishRain'],
      [2, 'room-buffet', 'buffet'],
      [3, 'room-disco', 'disco'],
    ]);
    expect(ofType('roomEvent.ended').map((e) => e.id)).toEqual([1, 2, 3]);
  });

  it('ends the effect when the celebration cuts the dance short, and announces the same room event again with the dance', () => {
    const { engine, chat, send, ofType } = withTeams({ u1: 1, u2: 2 });
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(23_000);
    send('u2', 'roomEvent');
    vi.advanceTimersByTime(1_000);
    expect(engine.snapshot().session.state).toBe('celebrate');
    expect(ofType('roomEvent.ended')).toEqual([{ type: 'roomEvent.ended', id: 1 }]);
    expect(engine.snapshot().roomEvent).toBeNull();

    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    const startedAt = Date.now();
    expect(ofType('roomEvent.started').at(-1)?.roomEvent).toEqual({
      id: 1,
      itemId: 'room-fish-rain',
      effect: 'fishRain',
      startedAt,
      endsAt: startedAt + 4_000,
    });
    expect(ofType('roomEvent.started')).toHaveLength(2);
  });

  it('adds a room event even when a queue is full, and plays room events one after another', () => {
    const { engine, send } = withTeams({ u1: 1, u2: 2 });
    for (let i = 0; i < 7; i += 1) send('u1', 'food');
    send('u1', 'roomEvent');
    send('u2', 'roomEvent');

    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'dance', 3: 'dance', 4: 'dance' });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'dance', 3: 'dance', 4: 'dance' });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'eat', 2: 'idle', 3: 'idle', 4: 'idle' });
    // Then the five meals that were waiting.
    vi.advanceTimersByTime(19_999);
    expect(engine.snapshot().catPlay[1]).toBe('eat');
    vi.advanceTimersByTime(1);
    expect(engine.snapshot().catPlay[1]).toBe('idle');
  });

  it('holds a room event through the celebration, then all four cats dance together', () => {
    const { engine, chat, send } = withTeams({ u1: 1, u2: 2 });
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(23_000);
    send('u2', 'roomEvent');
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'dance', 3: 'dance', 4: 'dance' });

    // Cut short by the celebration: the winner dances, the others look sad.
    vi.advanceTimersByTime(1_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });
    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'dance', 3: 'dance', 4: 'dance' });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
  });

  it('shows every cat idle while the host pauses, but still plays care actions', () => {
    const { engine, chat, send, playsOf } = withTeams({ u1: 1, u2: 2 });
    engine.command({ type: 'startSession' });
    engine.command({ type: 'nextRound' });
    engine.command({ type: 'pause' });
    send('u2', 'toy');
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'play', 3: 'idle', 4: 'idle' });
    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().catPlay[2]).toBe('idle');

    engine.command({ type: 'resume' });
    engine.handle(chat('u1', 'B'));
    vi.advanceTimersByTime(24_000);
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });
    // Paused in the celebration: every cat idle, and care actions still wait for intermission.
    engine.command({ type: 'pause' });
    expect(engine.snapshot().catPlay).toEqual({ 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' });
    send('u2', 'grooming');
    vi.advanceTimersByTime(10_000);
    expect(playsOf(2)).toEqual(['play', 'idle', 'sad', 'idle']);

    engine.command({ type: 'resume' });
    expect(engine.snapshot().catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });
    vi.advanceTimersByTime(6_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(playsOf(2)).toEqual(['play', 'idle', 'sad', 'idle', 'sad', 'groom']);
  });

  it('keeps a client that applies every event equal to a fresh snapshot while care actions play', () => {
    const { engine, events, send } = withTeams({ u1: 1, u2: 2 });
    const initial = engine.snapshot();
    send('u1', 'food');
    send('u1', 'toy');
    vi.advanceTimersByTime(1_000);
    send('u2', 'roomEvent');
    engine.command({ type: 'startSession' });
    engine.command({ type: 'pause' });
    expect(events.reduce(applyStageEvent, initial)).toEqual(engine.snapshot());
    vi.advanceTimersByTime(5_000);
    expect(events.reduce(applyStageEvent, initial)).toEqual(engine.snapshot());
  });
});

describe('GameEngine crash safety', () => {
  const START = Date.UTC(2026, 11, 22, 3); // Tuesday 22 December 2026, 10:00 in UTC+7

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Eight questions on eight topics, all answered B: each round asks the next one. */
  const bank: MultipleChoiceQuestion[] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    id: `c${n}`,
    topic: `topic ${n}`,
    kind: 'multipleChoice',
    prompt: `Crash question ${n}?`,
    choices: ['a', 'b', 'c', 'd'],
    answer: 'B',
  }));

  /** u1 (Lan) on team 1, u2 (Minh) on team 2, u3 (Hoa) on team 3 then switched to team 4. */
  function joinTeams(ctx: ReturnType<typeof setup>) {
    ctx.engine.handle(ctx.chat('u1', '1', 'Lan'));
    ctx.engine.handle(ctx.chat('u2', '2', 'Minh'));
    ctx.engine.handle(ctx.chat('u3', '3', 'Hoa'));
    ctx.engine.handle(ctx.chat('u3', '4', 'Hoa'));
  }

  /**
   * One round played to intermission: u1 answers right at once (15 points),
   * u2 two seconds later (13 points). Team 1 wins with 15, team 2 scores 13.
   */
  function playRound(ctx: ReturnType<typeof setup>) {
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(2_000);
    ctx.engine.handle(ctx.chat('u2', 'B', 'Minh'));
    vi.advanceTimersByTime(28_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');
  }

  /** Core dies: none of its timers ever fire again. Time goes on. */
  function crash() {
    const now = Date.now();
    vi.clearAllTimers();
    // Clearing the fake timers also resets the fake clock.
    vi.setSystemTime(now);
  }

  /** Four rounds, the last one after the checkpoint, then a crash with round 5 open. */
  function playFourRoundsAndCrash() {
    const before = setup(bank);
    joinTeams(before);
    before.engine.command({ type: 'startSession' });
    for (let i = 0; i < 4; i++) playRound(before);
    before.engine.command({ type: 'nextRound' });
    before.engine.handle(before.chat('u1', 'B', 'Lan'));
    crash();
    return before.store;
  }

  const roundScores = { 1: 15, 2: 13, 3: 0, 4: 0 };

  it('checkpoints rounds, answers, memberships and round scores after rounds 3 and 6', () => {
    const ctx = setup(bank);
    joinTeams(ctx);
    ctx.engine.command({ type: 'startSession' });
    playRound(ctx);
    playRound(ctx);
    expect(ctx.store.sessionHistory(1)).toMatchObject({ endedAt: null, memberships: [] });
    expect(ctx.store.sessionHistory(1)?.rounds.map((r) => r.closedAt)).toEqual([null, null]);

    playRound(ctx);
    const afterThree = ctx.store.sessionHistory(1);
    expect(afterThree?.endedAt).toBeNull();
    expect(afterThree?.rounds.map((r) => [r.number, r.closedAt, r.winnerCatId, r.teamScores])).toEqual([
      [1, START + 20_000, 1, roundScores],
      [2, START + 50_000, 1, roundScores],
      [3, START + 80_000, 1, roundScores],
    ]);
    expect(afterThree?.rounds[2]?.answers).toEqual([
      { userId: 'u1', catId: 1, text: 'B', correct: true, points: 15, latencyMs: 0 },
      { userId: 'u2', catId: 2, text: 'B', correct: true, points: 13, latencyMs: 2_000 },
    ]);
    expect(afterThree?.memberships).toEqual([
      { userId: 'u1', catId: 1, switches: 0, joinedAt: START },
      { userId: 'u2', catId: 2, switches: 0, joinedAt: START },
      { userId: 'u3', catId: 4, switches: 1, joinedAt: START },
    ]);

    playRound(ctx);
    playRound(ctx);
    expect(ctx.store.sessionHistory(1)?.rounds.map((r) => r.closedAt !== null)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);

    playRound(ctx);
    expect(ctx.store.sessionHistory(1)?.rounds.map((r) => r.closedAt !== null)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(ctx.store.sessionHistory(1)?.rounds[5]?.answers).toHaveLength(2);
    expect(ctx.store.sessionHistory(1)?.endedAt).toBeNull();
  });

  it('asks the host to resume or end a session that was never ended', () => {
    const store = playFourRoundsAndCrash();

    const after = setup(bank, {}, { store });
    const snapshot = after.engine.snapshot();
    expect(snapshot.unfinishedSession).toEqual({ sessionId: 1, startedAt: START, rounds: 3 });
    expect(snapshot.session).toMatchObject({ state: 'idle', roundNumber: 0 });
    expect(after.engine.command({ type: 'startSession' })).toMatchObject({ ok: false });
    expect(after.engine.snapshot().session.state).toBe('idle');
  });

  it('rejects resolving when there is no unfinished session', () => {
    const ctx = setup(bank);
    expect(ctx.engine.snapshot().unfinishedSession).toBeNull();
    expect(ctx.engine.command({ type: 'resolveUnfinishedSession', choice: 'resume' })).toMatchObject({
      ok: false,
    });
    expect(ctx.engine.snapshot().session.state).toBe('idle');
  });

  it('resumes from the last checkpoint: teams, switches, session scores, round count and asked questions', () => {
    const store = playFourRoundsAndCrash();
    const after = setup(bank, {}, { store });
    const initial = after.engine.snapshot();

    expect(after.engine.command({ type: 'resolveUnfinishedSession', choice: 'resume' })).toEqual({ ok: true });

    const snapshot = after.engine.snapshot();
    expect(snapshot.unfinishedSession).toBeNull();
    expect(snapshot.session).toMatchObject({ state: 'intermission', roundNumber: 3, paused: false });
    expect(snapshot.teams).toEqual([
      { catId: 1, members: 1 },
      { catId: 2, members: 1 },
      { catId: 3, members: 0 },
      { catId: 4, members: 1 },
    ]);
    expect(snapshot.leaderboard).toEqual({
      teams: [
        { catId: 1, sessionScore: 45, roundsWon: 3 },
        { catId: 2, sessionScore: 39, roundsWon: 0 },
        { catId: 3, sessionScore: 0, roundsWon: 0 },
        { catId: 4, sessionScore: 0, roundsWon: 0 },
      ],
      players: [
        { userId: 'u1', nickname: 'Lan', catId: 1, points: 45 },
        { userId: 'u2', nickname: 'Minh', catId: 2, points: 39 },
      ],
    });

    // u3 already used their one switch this session.
    after.engine.handle(after.chat('u3', '1', 'Hoa'));
    expect(after.ofType('team.joined')).toHaveLength(0);

    // Round 4 again, with a question nobody has seen yet (rounds 4 and 5 asked 4 and 5).
    after.engine.command({ type: 'nextRound' });
    expect(after.ofType('round.opened')[0]?.round).toMatchObject({ number: 4, prompt: 'Crash question 6?' });
    expect(after.events.reduce(applyStageEvent, initial)).toEqual(after.engine.snapshot());

    after.engine.handle(after.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(30_000);
    after.engine.command({ type: 'endSession' });

    const session = after.store.sessionHistory(1);
    expect(session?.rounds.map((r) => [r.number, r.questionId, r.discarded])).toEqual([
      [1, 'c1', false],
      [2, 'c2', false],
      [3, 'c3', false],
      [4, 'c6', false],
    ]);
    expect(session?.endedAt).not.toBeNull();
    // Team 1: 45 + 15 = 60, × 1.2 as session winner. Team 2: 39.
    expect(after.store.cats().map((c) => c.exp)).toEqual([72, 39, 0, 0]);
    expect(after.store.player('u1')).toMatchObject({ expTotal: 60 });
    expect(after.store.player('u2')).toMatchObject({ expTotal: 39 });
  });

  it('End after a restart saves EXP from the last checkpoint and discards the rounds after it', () => {
    const store = playFourRoundsAndCrash();
    vi.advanceTimersByTime(60_000);
    const after = setup(bank, {}, { store });
    const initial = after.engine.snapshot();

    expect(after.engine.command({ type: 'resolveUnfinishedSession', choice: 'end' })).toEqual({ ok: true });

    const snapshot = after.engine.snapshot();
    expect(snapshot.unfinishedSession).toBeNull();
    expect(snapshot.session).toMatchObject({ state: 'summary', roundNumber: 3 });
    expect(snapshot.sessionResult).toMatchObject({
      winnerCatIds: [1],
      rounds: 3,
      teams: [
        { catId: 1, sessionScore: 45, roundsWon: 3 },
        { catId: 2, sessionScore: 39, roundsWon: 0 },
        { catId: 3, sessionScore: 0, roundsWon: 0 },
        { catId: 4, sessionScore: 0, roundsWon: 0 },
      ],
    });
    expect(after.events.reduce(applyStageEvent, initial)).toEqual(after.engine.snapshot());
    // Ending there shows the same summary as End: the session winner dances, the others look sad.
    expect(snapshot.catPlay).toEqual({ 1: 'dance', 2: 'sad', 3: 'sad', 4: 'sad' });

    // 45 × 1.2 = 54 for the session winner; 39 for team 2.
    expect(store.cats().map((c) => c.exp)).toEqual([54, 39, 0, 0]);
    expect(store.player('u1')).toMatchObject({ expTotal: 45, expWeek: 45, expWeekKey: '2026-12-21' });
    expect(store.player('u2')).toMatchObject({ expTotal: 39 });
    const session = store.sessionHistory(1);
    expect(session?.endedAt).toBe(START + 4 * 30_000 + 60_000);
    expect(session?.winnerCatIds).toEqual([1]);
    expect(session?.rounds.map((r) => [r.number, r.discarded])).toEqual([
      [1, false],
      [2, false],
      [3, false],
      [4, true],
      [5, true],
    ]);

    vi.advanceTimersByTime(20_000);
    expect(after.engine.snapshot().session.state).toBe('idle');
    expect(after.engine.command({ type: 'startSession' })).toEqual({ ok: true });
    // A later restart finds nothing left to resolve from the first session.
    crash();
    expect(setup(bank, {}, { store }).engine.snapshot().unfinishedSession).toMatchObject({ sessionId: 2 });
  });

  it('resumes into the lobby when core crashed before the first checkpoint', () => {
    const before = setup(bank);
    joinTeams(before);
    before.engine.command({ type: 'startSession' });
    playRound(before);
    crash();

    const after = setup(bank, {}, { store: before.store });
    expect(after.engine.snapshot().unfinishedSession).toEqual({ sessionId: 1, startedAt: START, rounds: 0 });
    after.engine.command({ type: 'resolveUnfinishedSession', choice: 'resume' });
    expect(after.engine.snapshot().session).toMatchObject({ state: 'lobby', roundNumber: 0 });

    joinTeams(after);
    after.engine.command({ type: 'nextRound' });
    expect(after.ofType('round.opened')[0]?.round.number).toBe(1);
  });

  it('warns the host when the live stream ends, and keeps the session running until End', () => {
    const ctx = setup(bank);
    ctx.engine.handle({ type: 'streamEnd', ts: 0 });
    expect(ctx.ofType('admin.warning')).toHaveLength(0);

    joinTeams(ctx);
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    const initial = ctx.engine.snapshot();
    ctx.engine.handle({ type: 'streamEnd', ts: 0 });
    ctx.engine.handle({ type: 'connection', status: 'disconnected', detail: 'stream ended' });

    const warning = { kind: 'streamEnded', text: locale.adminWarning.streamEnded };
    expect(ctx.ofType('admin.warning')).toEqual([{ type: 'admin.warning', warning }]);
    expect(ctx.engine.snapshot().warnings).toEqual([warning]);

    // The round and the session play on.
    ctx.engine.handle(ctx.chat('u1', 'B', 'Lan'));
    vi.advanceTimersByTime(30_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');
    expect(ctx.ofType('round.closed')[0]?.result.winnerCatId).toBe(1);
    vi.advanceTimersByTime(10 * 60_000);
    expect(ctx.engine.snapshot().session.state).toBe('intermission');

    ctx.engine.command({ type: 'endSession' });
    expect(ctx.ofType('admin.warningCleared')).toEqual([{ type: 'admin.warningCleared', kind: 'streamEnded' }]);
    expect(ctx.engine.snapshot().warnings).toEqual([]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });
});

describe('GameEngine full session (week 2 acceptance)', () => {
  const START = Date.UTC(2026, 11, 22, 13); // Tuesday 22 December 2026, 20:00 in UTC+7

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const mc = (n: number, topic: string, answer: 'A' | 'B' | 'C' | 'D'): MultipleChoiceQuestion => ({
    id: `q${String(n).padStart(2, '0')}`,
    topic,
    kind: 'multipleChoice',
    prompt: `Question ${n}?`,
    choices: ['A?', 'B?', 'C?', 'D?'],
    answer,
  });
  const fillIn = (n: number, topic: string, answer: string): FillInQuestion => ({
    id: `q${String(n).padStart(2, '0')}`,
    topic,
    kind: 'fillIn',
    prompt: `Question ${n}?`,
    answer,
    aliases: [],
  });
  /** Topics alternate, so the rounds play the questions in id order. */
  const bank: Question[] = [
    mc(1, 'animals', 'A'),
    mc(2, 'food', 'B'),
    fillIn(3, 'animals', 'Con mèo'),
    mc(4, 'food', 'C'),
    mc(5, 'animals', 'D'),
    fillIn(6, 'food', 'Phở'),
    mc(7, 'animals', 'A'),
    fillIn(8, 'food', 'Sài Gòn'),
    mc(9, 'animals', 'B'),
    mc(10, 'food', 'C'),
  ];

  /**
   * Ten rounds with auto-advance, worked out by hand. Points: 15, 13, 12 for
   * the three fastest correct answers in the room, 10 after that. Round score =
   * points ÷ √(active team members), × 1.2 for the teams in last place (none
   * while all four are tied). The activity window spans the whole session, so
   * every team member stays active; its decay has its own test. Levels: 20 ×
   * n^1.5 EXP for level n (level 2 at 56.6, level 3 at 103.9, level 4 at 160).
   *
   * Teams: 1 = a1–a4 (√4 = 2), 2 = b1 (1), 3 = c1, c2 (√2) until c2 switches to
   * team 4 in round 6 (then 3 = c1, 4 = c2). x1 never joins a team.
   */
  it('plays a full ten-round session from Start to End and stores cat EXP, levels and player EXP', () => {
    const ctx = setup(bank, {}, {
      round: { autoAdvance: true },
      teams: { activeTeamMemberWindowSeconds: 3600 },
      progression: { levelBase: 20 },
    });
    const { engine, chat, ofType } = ctx;
    const initial = engine.snapshot();
    const state = () => engine.snapshot().session.state;

    let elapsed = 0;
    /** One comment, one second into the answer window after the previous one. */
    const say = (userId: string, text: string) => {
      vi.advanceTimersByTime(1_000);
      elapsed += 1_000;
      engine.handle(chat(userId, text));
    };
    /** Closes the answer window, then waits out reveal, celebrate and intermission. */
    const finishRound = (number: number, winner: boolean) => {
      expect(engine.snapshot().round?.number).toBe(number);
      vi.advanceTimersByTime(20_000 - elapsed);
      elapsed = 0;
      expect(state()).toBe('reveal');
      vi.advanceTimersByTime(4_000 + (winner ? 6_000 : 0));
      expect(state()).toBe('intermission');
      if (number < 10) {
        vi.advanceTimersByTime(10_000);
        expect(state()).toBe('answering');
      }
    };

    // Teams of different sizes, some joined before Start, some in the lobby.
    for (const userId of ['a1', 'a2', 'b1']) engine.handle(chat(userId, userId === 'b1' ? '2' : '1'));
    expect(engine.command({ type: 'startSession' })).toEqual({ ok: true });
    for (const userId of ['a3', 'a4']) engine.handle(chat(userId, '1'));
    engine.handle(chat('c1', '3'));
    engine.handle(chat('c2', '3'));
    expect(engine.snapshot().teams.map((t) => t.members)).toEqual([4, 1, 2, 0]);
    expect(engine.command({ type: 'nextRound' })).toEqual({ ok: true });

    // Round 1 (A), no comeback: team 1 (15 + 12) / 2 = 13.5, team 2 13. x1 has no team.
    say('a1', 'A');
    say('b1', 'A');
    say('c1', 'B');
    say('x1', 'A');
    say('a2', 'A');
    finishRound(1, true);
    expect(ofType('team.reminder')).toHaveLength(1);

    // Round 2 (B), comeback for 3 and 4: team 3 15 / √2 × 1.2 = 12.73, team 2 13.
    say('c1', 'B');
    say('b1', 'b');
    say('a3', 'C');
    finishRound(2, true);

    // Round 3 (fill-in "Con mèo"), comeback for 4: a1's second guess is right,
    // c2's one typo on a long answer counts. Team 1 (15 + 13) / 2 = 14, team 3 12 / √2 = 8.49.
    say('a1', 'con cho');
    say('a1', 'con meo');
    say('a4', 'CON MEO');
    say('b1', 'meo');
    say('c2', 'conmeoo');
    finishRound(3, true);

    // Round 4 (C) with a pause: b1's answer while paused doesn't count, and the
    // countdown continues from where it stopped. Team 1 15 / 2 = 7.5, team 2 13, team 3 12 / √2 = 8.49.
    say('a2', 'C');
    expect(engine.command({ type: 'pause' })).toEqual({ ok: true });
    vi.advanceTimersByTime(60_000);
    engine.handle(chat('b1', 'C'));
    expect(state()).toBe('answering');
    expect(engine.command({ type: 'resume' })).toEqual({ ok: true });
    say('b1', 'C');
    say('c1', 'C');
    finishRound(4, true);

    // Round 5 (D): nobody is right, so no winner and no celebration.
    say('a1', 'A');
    say('b1', 'B');
    finishRound(5, false);

    // Round 6 (fill-in "Phở"), comeback for 4. c2 switches to team 4 as the round
    // opens (a team command is never a guess); a second switch is ignored.
    // Team 4 15 × 1.2 = 18, team 3 12, team 1 13 / 2 = 6.5.
    engine.handle(chat('c2', '4'));
    engine.handle(chat('c2', '3'));
    expect(engine.snapshot().teams.map((t) => t.members)).toEqual([4, 1, 1, 1]);
    say('c2', 'pho');
    say('a1', 'bun');
    say('a1', 'pho');
    say('c1', 'Phở');
    finishRound(6, true);

    // Round 7 (A): team 1 (13 + 12 + 10 + 10) / 2 = 22.5, team 2 15.
    say('b1', 'A');
    say('a1', 'A');
    say('a2', 'a');
    say('a3', 'A');
    say('a4', 'A');
    finishRound(7, true);

    // Round 8 (fill-in "Sài Gòn"), comeback for 4: team 4 15 × 1.2 = 18, team 3 13.
    say('c2', 'sai gon');
    say('c1', 'saigonn');
    say('b1', 'ha noi');
    finishRound(8, true);

    // Round 9 (B): team 3 15, team 2 13.
    say('c1', 'B');
    say('b1', 'B');
    say('a1', 'D');
    finishRound(9, true);

    // Round 10 (C), comeback for 4: team 1 (15 + 13 + 12 + 10) / 2 = 25, team 4 10 × 1.2 = 12.
    say('a1', 'C');
    say('a2', 'C');
    say('a3', 'C');
    say('a4', 'C');
    say('c2', 'C');
    finishRound(10, true);

    const results = ofType('round.closed').map((e) => e.result);
    expect(results.map((r) => r.winnerCatId)).toEqual([1, 2, 1, 2, null, 4, 1, 4, 3, 1]);
    expect(results.map((r) => r.teamScores)).toEqual([
      { 1: 13.5, 2: 13, 3: 0, 4: 0 },
      { 1: 0, 2: 13, 3: 12.73, 4: 0 },
      { 1: 14, 2: 0, 3: 8.49, 4: 0 },
      { 1: 7.5, 2: 13, 3: 8.49, 4: 0 },
      { 1: 0, 2: 0, 3: 0, 4: 0 },
      { 1: 6.5, 2: 0, 3: 12, 4: 18 },
      { 1: 22.5, 2: 15, 3: 0, 4: 0 },
      { 1: 0, 2: 0, 3: 13, 4: 18 },
      { 1: 0, 2: 13, 3: 15, 4: 0 },
      { 1: 25, 2: 0, 3: 0, 4: 12 },
    ]);
    expect(engine.snapshot().leaderboard.teams).toEqual([
      { catId: 1, sessionScore: 89, roundsWon: 4 },
      { catId: 3, sessionScore: 69.71, roundsWon: 1 },
      { catId: 2, sessionScore: 67, roundsWon: 2 },
      { catId: 4, sessionScore: 48, roundsWon: 2 },
    ]);

    expect(engine.command({ type: 'endSession' })).toEqual({ ok: true });
    expect(state()).toBe('summary');
    const result = ofType('session.result')[0]?.result;
    expect(result?.winnerCatIds).toEqual([1]);
    expect(result?.rounds).toBe(10);

    // Cat EXP: team 1 89 × 1.2 = 106.8 → 107 (level 3), 67 and 69.71 → 70 (level 2), 48 (level 1).
    expect(ctx.store.cats().map(({ id, exp, level }) => ({ id, exp, level }))).toEqual([
      { id: 1, exp: 107, level: 3 },
      { id: 2, exp: 67, level: 2 },
      { id: 3, exp: 70, level: 2 },
      { id: 4, exp: 48, level: 1 },
    ]);
    expect(ofType('cat.levelup')).toEqual([
      { type: 'cat.levelup', catId: 1, level: 3, outfitId: 'outfit-a' },
      { type: 'cat.levelup', catId: 2, level: 2, outfitId: 'outfit-a' },
      { type: 'cat.levelup', catId: 3, level: 2, outfitId: 'outfit-a' },
    ]);

    // Player EXP: the points each player earned in the session.
    const playerExp = Object.fromEntries(
      ['a1', 'a2', 'a3', 'a4', 'b1', 'c1', 'c2'].map((id) => [id, ctx.store.player(id)?.expTotal]),
    );
    expect(playerExp).toEqual({ a1: 71, a2: 52, a3: 22, a4: 33, b1: 67, c1: 67, c2: 52 });
    expect(ctx.store.player('c1')).toMatchObject({ expWeek: 67, expWeekKey: '2026-12-21' });
    expect(ctx.store.player('x1')).toBeUndefined();

    const history = ctx.store.sessionHistory(1);
    expect(history?.endedAt).not.toBeNull();
    expect(history?.winnerCatIds).toEqual([1]);
    expect(history?.rounds).toHaveLength(10);
    expect(history?.memberships.find((m) => m.userId === 'c2')).toMatchObject({ catId: 4, switches: 1 });

    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(engine.snapshot());
  });
});

describe('GameEngine audio settings', () => {
  it('starts with the music switch and master volume from the audio config', () => {
    const { engine } = setup(questions, {}, { audio: { musicOn: false, masterVolume: 0.6 } });
    expect(engine.snapshot().audio).toEqual({ musicOn: false, masterVolume: 0.6 });
  });

  it('applies the music and master volume host commands, and a fresh snapshot keeps them', () => {
    const ctx = setup();
    const initial = ctx.engine.snapshot();

    expect(ctx.engine.command({ type: 'setMusic', enabled: false })).toEqual({ ok: true });
    expect(ctx.engine.command({ type: 'setMasterVolume', volume: 0.25 })).toEqual({ ok: true });

    // A reloaded overlay asks for a fresh snapshot.
    expect(ctx.engine.snapshot().audio).toEqual({ musicOn: false, masterVolume: 0.25 });
    expect(ctx.ofType('audio.settings').map((e) => e.audio)).toEqual([
      { musicOn: false, masterVolume: 1 },
      { musicOn: false, masterVolume: 0.25 },
    ]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('accepts audio commands in every session state, even mid-round and paused', () => {
    const ctx = setup();
    ctx.engine.handle(ctx.chat('u1', '1'));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    ctx.engine.command({ type: 'pause' });

    expect(ctx.engine.command({ type: 'setMusic', enabled: false })).toEqual({ ok: true });
    expect(ctx.engine.command({ type: 'setMasterVolume', volume: 0 })).toEqual({ ok: true });
    expect(ctx.engine.snapshot().audio).toEqual({ musicOn: false, masterVolume: 0 });
    expect(ctx.engine.snapshot().session).toMatchObject({ state: 'answering', paused: true });
  });

  it('warns the host while the stage reports its audio blocked, and clears it once audio plays', () => {
    const ctx = setup();
    const initial = ctx.engine.snapshot();

    ctx.engine.stageAudio('stage-1', 'blocked');
    const warning = { kind: 'audioBlocked', text: locale.adminWarning.audioBlocked };
    expect(ctx.ofType('admin.warning')).toEqual([{ type: 'admin.warning', warning }]);
    expect(ctx.engine.snapshot().warnings).toEqual([warning]);

    ctx.engine.stageAudio('stage-1', 'resumed');
    expect(ctx.ofType('admin.warningCleared')).toEqual([
      { type: 'admin.warningCleared', kind: 'audioBlocked' },
    ]);
    expect(ctx.engine.snapshot().warnings).toEqual([]);
    expect(ctx.events.reduce(applyStageEvent, initial)).toEqual(ctx.engine.snapshot());
  });

  it('ignores a resumed report when no block was reported', () => {
    const ctx = setup();
    ctx.engine.stageAudio('stage-1', 'resumed');
    expect(ctx.ofType('admin.warningCleared')).toEqual([]);
  });

  it('keeps the warning while any connected stage is still blocked', () => {
    const ctx = setup();
    ctx.engine.stageAudio('obs', 'blocked');
    ctx.engine.stageAudio('preview', 'blocked');
    expect(ctx.ofType('admin.warning')).toHaveLength(1);

    ctx.engine.stageAudio('preview', 'resumed');
    expect(ctx.engine.snapshot().warnings.map((w) => w.kind)).toEqual(['audioBlocked']);

    ctx.engine.stageAudio('obs', 'resumed');
    expect(ctx.engine.snapshot().warnings).toEqual([]);
  });

  it('clears the warning when the blocked stage disconnects, e.g. the overlay is reloaded', () => {
    const ctx = setup();
    ctx.engine.stageAudio('stage-1', 'blocked');

    ctx.engine.stageLeft('stage-1');
    expect(ctx.ofType('admin.warningCleared')).toEqual([
      { type: 'admin.warningCleared', kind: 'audioBlocked' },
    ]);
    expect(ctx.engine.snapshot().warnings).toEqual([]);

    // A stage that never reported a block leaving changes nothing.
    ctx.engine.stageLeft('stage-2');
    expect(ctx.ofType('admin.warningCleared')).toHaveLength(1);
  });
});

describe("GameEngine with the mock bridge's simulated viewers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Ten fake viewers wired into the engine, each in a team. */
  async function withSimulatedViewers(roundQuestions: readonly Question[]) {
    const ctx = setup(roundQuestions);
    let seed = 3;
    const bridge = new MockBridge(() => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    });
    await bridge.start((e) => ctx.engine.handle(e));
    bridge.simulateViewers(10);
    vi.advanceTimersByTime(3_000);
    return { ...ctx, bridge };
  }

  function simulateAnswers(ctx: Awaited<ReturnType<typeof withSimulatedViewers>>) {
    const open = ctx.engine.openQuestion();
    if (!open) throw new Error('no question is open');
    ctx.bridge.simulateAnswers(open.question, open.endsAt - Date.now());
  }

  it("turns the admin simulator's gifts into items for the chosen team, or thanks a giver without one", async () => {
    const ctx = await withSimulatedViewers(questions);
    ctx.engine.command({ type: 'startSession' });
    ctx.bridge.simulateGift({ giftId: 5655, giftName: 'Rose', diamonds: 1 }, 3, 2);
    ctx.bridge.simulateGift({ giftId: 0, giftName: 'Mystery', diamonds: 150 }, 1, 4);
    ctx.bridge.simulateGift({ giftId: 0, giftName: 'Mystery', diamonds: 1000 }, 3, 1);
    ctx.bridge.simulateGift({ giftId: 5655, giftName: 'Rose', diamonds: 1 }, 1, null);

    expect(ctx.ofType('gift.received').map((e) => [e.catId, e.item?.name ?? null])).toEqual([
      [2, 'hạt khô'],
      [4, 'cá hồi'],
      [1, 'Mưa cá'],
      [null, null],
    ]);
    expect(ctx.store.gifts().map((g) => [g.userId, g.catId, g.itemId, g.repeatCount])).toEqual([
      ['mock-giver-2', 2, 'food-kibble', 3],
      ['mock-giver-4', 4, 'food-salmon', 1],
      ['mock-giver-1', 1, 'room-fish-rain', 3],
      ['mock-giver-none', null, null, 1],
    ]);
  });

  it('offers the open question for simulation only while answers are accepted', async () => {
    const ctx = await withSimulatedViewers(questions);
    expect(ctx.engine.openQuestion()).toBeNull();
    ctx.engine.command({ type: 'startSession' });
    expect(ctx.engine.openQuestion()).toBeNull();

    ctx.engine.command({ type: 'nextRound' });
    const endsAt = ctx.engine.snapshot().round?.endsAt;
    expect(ctx.engine.openQuestion()).toEqual({ question: questions[0], endsAt });

    ctx.engine.command({ type: 'pause' });
    expect(ctx.engine.openQuestion()).toBeNull();
    ctx.engine.command({ type: 'resume' });
    vi.advanceTimersByTime(20_000);
    expect(ctx.engine.snapshot().session.state).toBe('reveal');
    expect(ctx.engine.openQuestion()).toBeNull();
  });

  it('lets simulated viewers answer a multiple-choice round, some right, some wrong', async () => {
    const ctx = await withSimulatedViewers(questions);
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    simulateAnswers(ctx);
    vi.advanceTimersByTime(20_000);

    const result = ctx.ofType('round.closed')[0]?.result;
    expect(result?.correctPlayers).toHaveLength(6);
    expect(result?.winnerCatId).not.toBeNull();
    expect(Object.values(ctx.ofType('round.tick').at(-1)?.answeredByTeam ?? {}).reduce((a, b) => a + b)).toBe(10);
  });

  it('lets simulated viewers answer a fill-in round, some right, some wrong', async () => {
    const fillIn: FillInQuestion = {
      id: 'f1',
      topic: 'animals',
      kind: 'fillIn',
      prompt: 'Fill in one?',
      answer: 'Con mèo',
      aliases: [],
    };
    const ctx = await withSimulatedViewers([fillIn]);
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    simulateAnswers(ctx);
    vi.advanceTimersByTime(20_000);

    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers).toHaveLength(6);
  });
});

describe('SQLite store on disk', () => {
  it('keeps question use across a restart', () => {
    vi.useFakeTimers();
    const dir = mkdtempSync(join(tmpdir(), 'miu-store-'));
    try {
      const path = join(dir, 'nested', 'miu.db');
      const before = setup(questions, {}, { store: syncedStore(path) });
      before.engine.command({ type: 'startSession' });
      before.engine.command({ type: 'nextRound' });
      before.engine.command({ type: 'endSession' });
      before.store.close();

      const after = setup(questions, {}, { store: syncedStore(path) });
      after.engine.command({ type: 'startSession' });
      after.engine.command({ type: 'nextRound' });
      expect(after.ofType('round.opened')[0]?.round.prompt).toBe('Question two?');
      after.store.close();
    } finally {
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function syncedStore(path: string): Store {
    const store = openStore(path);
    store.syncQuestions(questions);
    return store;
  }
});
