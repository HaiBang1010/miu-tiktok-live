import { applyStageEvent, type LiveEvent, type StageEvent } from '@miu/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemClock } from '../src/clock.js';
import type { CatConfig, GameConfig } from '../src/config.js';
import { GameEngine } from '../src/game/engine.js';
import { createSanitizer } from '../src/moderation.js';
import { createSampleQuestionSource, type MultipleChoiceQuestion } from '../src/questions/index.js';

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
    celebrateSeconds: 6,
    intermissionSeconds: [10, 15],
    autoAdvance: true,
    fillInMaxGuesses: 3,
  },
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

function setup(scoring: Partial<GameConfig['scoring']> = {}) {
  const events: StageEvent[] = [];
  const engine = new GameEngine({
    game: { ...game, scoring: { ...game.scoring, ...scoring } },
    cats,
    bridgeMode: 'mock',
    sanitize: createSanitizer(['badname']),
    emit: (e) => events.push(e),
    clock: systemClock,
    questions: createSampleQuestionSource(questions),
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
  return { engine, events, chat, ofType };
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

describe('GameEngine round result', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Joins every player (a join is a comment, so they are active), then opens round 1 (answer B). */
  function startRound(teams: Record<string, 1 | 2 | 3 | 4>, scoring?: Partial<GameConfig['scoring']>) {
    const ctx = setup(scoring);
    for (const [userId, catId] of Object.entries(teams)) ctx.engine.handle(ctx.chat(userId, String(catId)));
    ctx.engine.command({ type: 'startSession' });
    ctx.engine.command({ type: 'nextRound' });
    const answer = (userId: string, letter: string) => ctx.engine.handle(ctx.chat(userId, letter));
    const closed = () => ctx.ofType('round.closed').at(-1)?.result;
    return { ...ctx, answer, closed };
  }

  it('lets a small team beat a big team: round score is points over √active members', () => {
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
    engine.handle(chat('c', 'A')); // wrong answer from an inactive member
    engine.handle(chat('d', 'C')); // wrong answer from an inactive member
    vi.advanceTimersByTime(20_000);

    // Active: a (answered correctly) and b (chatted) → 15 / √2.
    expect(ofType('round.closed')[0]?.result.teamScores[1]).toBe(10.61);
  });
});
