import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyStageEvent, type LiveEvent, type StageEvent } from '@miu/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/clock.js';
import type { CatConfig, GameConfig } from '../src/config.js';
import { GameEngine } from '../src/game/engine.js';
import { createSanitizer } from '../src/moderation.js';
import { createQuestionBank, type MultipleChoiceQuestion } from '../src/questions/index.js';
import { openStore, type Store } from '../src/store/index.js';

const cats: CatConfig[] = [
  { id: 1, name: 'Cat 1', color: '#111111' },
  { id: 2, name: 'Cat 2', color: '#222222' },
  { id: 3, name: 'Cat 3', color: '#333333' },
  { id: 4, name: 'Cat 4', color: '#444444' },
];

const game = {
  teams: { maxSwitchesPerSession: 1, activeMemberWindowSeconds: 180 },
  round: {
    answeringSeconds: 20,
    revealSeconds: 4,
    intermissionSeconds: [10, 15],
    autoAdvance: true,
    fillInMaxGuesses: 3,
  },
  questions: { repeatWindowDays: 7 },
  scoring: { correctPoints: 10, speedBonus: [5, 3, 2], comebackMultiplier: 1.2 },
} as GameConfig;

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
 * An engine on a real SQLite store. Pass `store` to share one database between
 * engines (a later session, or core after a restart). The random source picks
 * the first eligible question, so rounds follow the bank's id order.
 */
function setup(options: { store?: Store } = {}) {
  const store = options.store ?? openStore(':memory:');
  if (!options.store) store.syncQuestions(questions);
  const events: StageEvent[] = [];
  const engine = new GameEngine({
    game,
    cats,
    bridgeMode: 'mock',
    sanitize: createSanitizer(['badname']),
    emit: (e) => events.push(e),
    clock: systemClock,
    store,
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

  it('tracks viewers and bridge status in the snapshot', () => {
    const { engine } = setup();
    engine.handle({ type: 'viewers', count: 42, ts: 0 });
    engine.handle({ type: 'connection', status: 'connected' });
    const snapshot = engine.snapshot();
    expect(snapshot.viewers).toBe(42);
    expect(snapshot.bridge).toMatchObject({ mode: 'mock', status: 'connected' });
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
    expect(closed[0]?.result).toEqual({
      answer: 'B',
      correctPlayers: [{ userId: 'u1', nickname: 'Lan', catId: 1, points: 10 }],
    });
    expect(engine.snapshot().session.state).toBe('reveal');
    expect(engine.snapshot().round?.result).toEqual(closed[0]?.result);

    vi.advanceTimersByTime(4_000);
    expect(engine.snapshot().session.state).toBe('intermission');
    expect(engine.snapshot().round).toBeNull();
    expect(ofType('session.state').map((e) => e.session.state)).toEqual([
      'lobby',
      'answering',
      'reveal',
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

  it('ignores answers from viewers without a team', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', 'B'));
    expect(ctx.ofType('round.tick')).toHaveLength(0);
    vi.advanceTimersByTime(20_000);
    expect(correctIds(ctx)).toEqual([]);
  });

  it('lets a viewer who joins while the round is open answer it', () => {
    const ctx = openFirstRound();
    ctx.engine.handle(ctx.chat('u1', '3'));
    expect(ctx.ofType('team.joined')).toHaveLength(1);
    ctx.engine.handle(ctx.chat('u1', 'B'));
    vi.advanceTimersByTime(20_000);
    expect(ctx.ofType('round.closed')[0]?.result.correctPlayers).toEqual([
      { userId: 'u1', nickname: 'u1', catId: 3, points: 10 },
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

  it('does not repeat a question from an earlier session within the repeat window', () => {
    const first = setup();
    expect(playSession(first, 1)).toEqual(['Question one?']);

    vi.advanceTimersByTime(6 * DAY);
    const later = setup({ store: first.store });
    expect(playSession(later, 1)).toEqual(['Question two?']);
  });

  it('offers a question again once the repeat window has passed', () => {
    const first = setup();
    playSession(first, 2);

    vi.advanceTimersByTime(7 * DAY);
    const later = setup({ store: first.store });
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
    const ctx = setup({ store });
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

describe('SQLite store on disk', () => {
  it('keeps question use across a restart', () => {
    vi.useFakeTimers();
    const dir = mkdtempSync(join(tmpdir(), 'miu-store-'));
    try {
      const path = join(dir, 'nested', 'miu.db');
      const before = setup({ store: syncedStore(path) });
      before.engine.command({ type: 'startSession' });
      before.engine.command({ type: 'nextRound' });
      before.store.close();

      const after = setup({ store: syncedStore(path) });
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
