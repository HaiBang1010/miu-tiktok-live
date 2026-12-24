import {
  byTeam,
  CAT_IDS,
  type CatClipState,
  type CatOutfit,
  type CatView,
  type GameSnapshot,
  type Item,
  type RoomEventView,
  type RoundView,
  type SessionState,
  type StageEvent,
} from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { vi as locale } from '@miu/shared/i18n/vi';
import { createStagePresenter, type PresenterState } from '../src/presenter.js';

const T0 = 1_000_000;

const toastConfig = { maxVisible: 3, seconds: 3, maxQueued: 6 };

const ALL_STATES: CatClipState[] = ['idle', 'dance', 'sad'];
const CARE_STATES: CatClipState[] = ['eat', 'play', 'groom'];

/**
 * Outfits as the manifest lists them: default in the team colour with the care
 * clips too, then two unlocks, the last with a gradient border.
 */
function outfits(color: string, states: CatClipState[] = ALL_STATES): CatOutfit[] {
  return [
    { id: 'default', unlockLevel: 1, border: color, states: [...states, ...CARE_STATES] },
    { id: 'outfit-a', unlockLevel: 2, border: '#CBD5E1', states },
    { id: 'outfit-c', unlockLevel: 7, border: ['#F59E0B', '#EC4899', '#8B5CF6'], states },
  ];
}

/** A level 1 cat with no EXP yet; level 2 starts at 1415 EXP. */
function cat(
  view: Pick<CatView, 'id' | 'name' | 'color'> & Partial<CatView> & { states?: CatClipState[] },
): CatView {
  const { states, ...rest } = view;
  return {
    level: 1,
    exp: 0,
    levelStartExp: 0,
    nextLevelExp: 1415,
    outfitId: 'default',
    outfits: outfits(view.color, states),
    ...rest,
  };
}

function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    cats: [
      cat({ id: 1, name: 'Cam', color: '#111111' }),
      cat({ id: 2, name: 'Xam', color: '#222222' }),
      cat({ id: 3, name: 'Mun', color: '#333333' }),
      // No outfit of Tam's has a sad clip.
      cat({ id: 4, name: 'Tam', color: '#444444', states: ['idle', 'dance'] }),
    ],
    teams: CAT_IDS.map((catId) => ({ catId, members: 0 })),
    viewers: 0,
    bridge: { mode: 'mock', status: 'connected' },
    session: { state: 'idle', roundNumber: 0, autoAdvance: true, paused: false },
    round: null,
    leaderboard: {
      teams: CAT_IDS.map((catId) => ({ catId, sessionScore: 0, roundsWon: 0 })),
      players: [],
    },
    catPlay: byTeam(() => 'idle' as const),
    catItems: byTeam((): string | null => null),
    roomEvent: null,
    sessionResult: null,
    unfinishedSession: null,
    warnings: [],
    audio: { musicOn: true, masterVolume: 1 },
    headKeepers: byTeam(() => null),
    ...overrides,
  };
}

function round(overrides: Partial<RoundView> = {}): RoundView {
  return {
    roundId: 'r1',
    number: 3,
    prompt: 'Which cat is orange?',
    choices: ['Cam', 'Xam', 'Mun', 'Tam'],
    guessLimit: null,
    endsAt: T0 + 20_000,
    answeredByTeam: { 1: 0, 2: 0, 3: 0, 4: 0 },
    result: null,
    ...overrides,
  };
}

const contentConfig = {
  pageSeconds: 8,
  nicknameMaxChars: 16,
  largePromptMaxChars: 38,
  urgentSeconds: 5,
  fastestPlayers: 3,
  leaderboardPlayers: 5,
  summaryPlayers: 3,
};

/** The food items the buffet effect draws, and one item of each other kind. */
const ITEMS: Item[] = [
  { id: 'food-kibble', category: 'food', tier: 1, name: 'hạt khô' },
  { id: 'toy-yarn', category: 'toy', tier: 1, name: 'cuộn len' },
  { id: 'food-salmon', category: 'food', tier: 3, name: 'cá hồi' },
  { id: 'room-buffet', category: 'roomEvent', name: 'Tiệc buffet', effect: 'buffet' },
];

const presenter = createStagePresenter(
  { toasts: toastConfig, content: contentConfig, catClips: { levelUpClipSeconds: 4 } },
  { countdownTickSeconds: 5 },
  ITEMS,
);

/** Feeds `events` to a fresh presenter, all at `now`. */
function feed(events: StageEvent[], now = T0, state: PresenterState = presenter.initial): PresenterState {
  return events.reduce((s, event) => presenter.receive(s, event, now), state);
}

function withSession(state: SessionState, extra: Partial<GameSnapshot> = {}, paused = false) {
  return feed([
    {
      type: 'state.snapshot',
      snapshot: snapshot({
        session: { state, roundNumber: 3, autoAdvance: true, paused },
        ...extra,
      }),
    },
  ]);
}

const [cam, xam, mun, tam] = snapshot().cats as [CatView, CatView, CatView, CatView];

/** A player who scored for `cat`. */
const player = (userId: string, nickname: string, cat: CatView, points: number) => ({
  userId,
  nickname,
  catId: cat.id,
  points,
});

const LONG_NAME = 'NguyenVanAnhDepTrai99';
const LONG_NAME_CUT = 'NguyenVanAnhDepT…';

describe('stage presenter: joining', () => {
  it('shows joining instructions with each cat, numbered by its cat id, in idle and lobby', () => {
    expect(presenter.present(withSession('idle'), T0).contentZone).toEqual({
      mode: 'joining',
      lobby: false,
      cats: [cam, xam, mun, tam],
    });
    expect(presenter.present(withSession('lobby'), T0).contentZone).toMatchObject({
      mode: 'joining',
      lobby: true,
    });
  });
});

describe('stage presenter: answering', () => {
  it('shows the question with its choices lettered A–D', () => {
    const state = withSession('answering', { round: round() });
    expect(presenter.present(state, T0).contentZone).toEqual({
      mode: 'question',
      roundId: 'r1',
      prompt: 'Which cat is orange?',
      promptSize: 'large',
      choices: [
        { letter: 'A', text: 'Cam' },
        { letter: 'B', text: 'Xam' },
        { letter: 'C', text: 'Mun' },
        { letter: 'D', text: 'Tam' },
      ],
      guessLimit: null,
      countdown: { secondsLeft: 20, fraction: 1, urgent: false },
    });
  });

  it('draws a question too long for the large size at the small size', () => {
    const atLimit = 'x'.repeat(contentConfig.largePromptMaxChars);
    const overLimit = 'x'.repeat(contentConfig.largePromptMaxChars + 1);
    const size = (prompt: string) =>
      presenter.present(withSession('answering', { round: round({ prompt }) }), T0).contentZone;
    expect(size(atLimit)).toMatchObject({ promptSize: 'large' });
    expect(size(overLimit)).toMatchObject({ promptSize: 'small' });
  });

  it('shows the fill-in hint data instead of choices for a fill-in question', () => {
    const state = withSession('answering', { round: round({ choices: null, guessLimit: 3 }) });
    expect(presenter.present(state, T0).contentZone).toMatchObject({ choices: null, guessLimit: 3 });
  });

  it('counts the ring down from endsAt with the time passed in, pulsing in the last five seconds', () => {
    const state = withSession('answering', { round: round({ endsAt: T0 + 20_000 }) });
    const countdown = (now: number) => {
      const zone = presenter.present(state, now).contentZone;
      return zone.mode === 'question' ? zone.countdown : undefined;
    };
    expect(countdown(T0 + 10_000)).toEqual({ secondsLeft: 10, fraction: 0.5, urgent: false });
    expect(countdown(T0 + 14_999)).toEqual({ secondsLeft: 6, fraction: 0.25005, urgent: false });
    expect(countdown(T0 + 15_200)).toEqual({ secondsLeft: 5, fraction: 0.24, urgent: true });
    expect(countdown(T0 + 25_000)).toEqual({ secondsLeft: 0, fraction: 0, urgent: true });
  });

  it('keeps the ring on the full answer window after a pause and resume', () => {
    // Paused at 10 s; resumed 20 s later with the 10 s it had left.
    const resumed = feed(
      [{ type: 'round.opened', round: round({ endsAt: T0 + 40_000 }) }],
      T0 + 30_000,
      withSession('answering', { round: round({ endsAt: T0 + 20_000 }) }),
    );
    expect(presenter.present(resumed, T0 + 30_000).contentZone).toMatchObject({
      countdown: { secondsLeft: 10, fraction: 0.5 },
    });
  });

  it('starts the ring full for the next round', () => {
    const next = feed(
      [{ type: 'round.opened', round: round({ roundId: 'r2', endsAt: T0 + 60_000 + 15_000 }) }],
      T0 + 60_000,
      withSession('answering', { round: round({ endsAt: T0 + 20_000 }) }),
    );
    expect(presenter.present(next, T0 + 60_000).contentZone).toMatchObject({
      roundId: 'r2',
      countdown: { secondsLeft: 15, fraction: 1 },
    });
  });
});

const result = {
  answer: 'A',
  correctPlayers: [player('u1', 'Lan', cam, 15)],
  teamScores: { 1: 15, 2: 0, 3: 0, 4: 0 },
  comebackCatIds: [],
  winnerCatId: 1 as const,
  topPlayers: [player('u1', 'Lan', cam, 15)],
};

describe('stage presenter: after the answer window', () => {
  it.each(['reveal', 'celebrate'] as const)(
    'shows the correct choice, the round winner and the fastest correct players in %s',
    (state) => {
      const r = round({ result });
      expect(presenter.present(withSession(state, { round: r }), T0).contentZone).toEqual({
        mode: 'result',
        roundId: 'r1',
        prompt: 'Which cat is orange?',
        promptSize: 'large',
        choices: [
          { letter: 'A', text: 'Cam', correct: true },
          { letter: 'B', text: 'Xam', correct: false },
          { letter: 'C', text: 'Mun', correct: false },
          { letter: 'D', text: 'Tam', correct: false },
        ],
        answer: 'A',
        winner: cam,
        fastest: ['Lan'],
        moreCorrect: 0,
      });
    },
  );

  it('names the first correct answers as the fastest, cut to three, with the rest counted', () => {
    const correctPlayers = [
      player('u1', 'An', cam, 15),
      player('u2', LONG_NAME, xam, 13),
      player('u3', 'Binh', cam, 12),
      player('u4', 'Chi', mun, 10),
      player('u5', 'Dung', tam, 10),
    ];
    const r = round({ result: { ...result, correctPlayers } });
    expect(presenter.present(withSession('reveal', { round: r }), T0).contentZone).toMatchObject({
      fastest: ['An', LONG_NAME_CUT, 'Binh'],
      moreCorrect: 2,
    });
  });

  it('says no team won when nobody answered correctly', () => {
    const r = round({
      choices: null,
      guessLimit: 3,
      result: { ...result, answer: 'mèo', correctPlayers: [], winnerCatId: null, topPlayers: [] },
    });
    expect(presenter.present(withSession('reveal', { round: r }), T0).contentZone).toMatchObject({
      choices: null,
      answer: 'mèo',
      winner: null,
      fastest: [],
      moreCorrect: 0,
    });
  });

  it('shows the round result once round.closed arrives', () => {
    const state = feed(
      [
        { type: 'round.closed', roundId: 'r1', result },
        {
          type: 'session.state',
          session: { state: 'reveal', roundNumber: 3, autoAdvance: true, paused: false },
        },
      ],
      T0,
      withSession('answering', { round: round() }),
    );
    expect(presenter.present(state, T0).contentZone).toMatchObject({ mode: 'result', winner: cam });
  });
});

describe('stage presenter: leaderboard', () => {
  it('shows team session scores, rounds won and the top five players in intermission', () => {
    const leaderboard = {
      teams: [
        { catId: 2 as const, sessionScore: 28, roundsWon: 2 },
        { catId: 1 as const, sessionScore: 15, roundsWon: 1 },
        { catId: 3 as const, sessionScore: 0, roundsWon: 0 },
        { catId: 4 as const, sessionScore: 0, roundsWon: 0 },
      ],
      players: [
        player('u2', LONG_NAME, xam, 28),
        player('u1', 'Lan', cam, 15),
        player('u3', 'An', xam, 10),
        player('u4', 'Binh', mun, 5),
        player('u5', 'Chi', tam, 2),
      ],
    };
    expect(presenter.present(withSession('intermission', { leaderboard }), T0).contentZone).toEqual({
      mode: 'leaderboard',
      teams: [
        { cat: xam, score: 28, roundsWon: 2 },
        { cat: cam, score: 15, roundsWon: 1 },
        { cat: mun, score: 0, roundsWon: 0 },
        { cat: tam, score: 0, roundsWon: 0 },
      ],
      players: [
        { userId: 'u2', nickname: LONG_NAME_CUT, cat: xam, points: 28 },
        { userId: 'u1', nickname: 'Lan', cat: cam, points: 15 },
        { userId: 'u3', nickname: 'An', cat: xam, points: 10 },
        { userId: 'u4', nickname: 'Binh', cat: mun, points: 5 },
        { userId: 'u5', nickname: 'Chi', cat: tam, points: 2 },
      ],
    });
  });
});

describe('stage presenter: summary', () => {
  const sessionResult = {
    teams: [
      { catId: 1 as const, sessionScore: 89, roundsWon: 4 },
      { catId: 3 as const, sessionScore: 69.71, roundsWon: 1 },
      { catId: 2 as const, sessionScore: 67, roundsWon: 2 },
      { catId: 4 as const, sessionScore: 0, roundsWon: 0 },
    ],
    winnerCatIds: [1 as const],
    players: [
      player('u1', LONG_NAME, cam, 71),
      player('u2', 'Lan', xam, 67),
      player('u3', 'An', mun, 67),
      player('u4', 'Binh', cam, 52),
    ],
    rounds: 10,
    catExpGained: { 1: 107, 2: 67, 3: 70, 4: 0 },
    levelUps: [
      { catId: 1 as const, level: 3, outfitId: null },
      { catId: 3 as const, level: 2, outfitId: 'outfit-a' },
    ],
  };

  it('shows the winner, team scores with the cat EXP earned and level-up lines, and the top three players', () => {
    expect(presenter.present(withSession('summary', { sessionResult }), T0).contentZone).toEqual({
      mode: 'summary',
      winners: [cam],
      teams: [
        { cat: cam, score: 89, roundsWon: 4, expGained: 107, levelUp: 'Lên cấp 3!' },
        // A level-up that unlocks an outfit says so in a line as short, since the row names the cat.
        { cat: mun, score: 69.71, roundsWon: 1, expGained: 70, levelUp: 'Cấp 2 · đồ mới!' },
        { cat: xam, score: 67, roundsWon: 2, expGained: 67, levelUp: null },
        { cat: tam, score: 0, roundsWon: 0, expGained: 0, levelUp: null },
      ],
      players: [
        { userId: 'u1', nickname: LONG_NAME_CUT, cat: cam, points: 71 },
        { userId: 'u2', nickname: 'Lan', cat: xam, points: 67 },
        { userId: 'u3', nickname: 'An', cat: mun, points: 67 },
      ],
    });
  });

  it('shows shared winners, or none when no team scored', () => {
    const shared = { ...sessionResult, winnerCatIds: [1 as const, 3 as const] };
    expect(presenter.present(withSession('summary', { sessionResult: shared }), T0).contentZone).toMatchObject({
      winners: [cam, mun],
    });
    const none = { ...sessionResult, winnerCatIds: [] };
    expect(presenter.present(withSession('summary', { sessionResult: none }), T0).contentZone).toMatchObject({
      winners: [],
    });
  });
});

describe('stage presenter: head keeper pages', () => {
  const headKeepers = {
    1: { userId: 'u1', nickname: 'Lan', correctAnswers: 23 },
    2: null,
    3: { userId: 'u3', nickname: LONG_NAME, correctAnswers: 1 },
    4: null,
  };
  const sessionResult = {
    teams: CAT_IDS.map((catId) => ({ catId, sessionScore: 0, roundsWon: 0 })),
    winnerCatIds: [],
    players: [],
    rounds: 1,
    catExpGained: { 1: 0, 2: 0, 3: 0, 4: 0 },
    levelUps: [],
  };
  const sessionState = (state: SessionState): StageEvent => ({
    type: 'session.state',
    session: { state, roundNumber: 3, autoAdvance: true, paused: false },
  });
  const mode = (state: PresenterState, now: number) => presenter.present(state, now).contentZone.mode;

  it("shows one line per cat with its head keeper's correct answers, or that it has none", () => {
    const state = withSession('idle', { headKeepers });
    expect(presenter.present(state, T0 + 8_000).contentZone).toEqual({
      mode: 'headKeepers',
      lines: [
        { cat: cam, keeper: { nickname: 'Lan', correctAnswers: 23 } },
        { cat: xam, keeper: null },
        // Nicknames are cut like in toasts.
        { cat: mun, keeper: { nickname: LONG_NAME_CUT, correctAnswers: 1 } },
        { cat: tam, keeper: null },
      ],
    });
  });

  it('alternates the joining instructions and the head keepers every page, starting on the instructions', () => {
    const state = withSession('idle', { headKeepers });
    expect(mode(state, T0)).toBe('joining');
    expect(mode(state, T0 + 7_999)).toBe('joining');
    expect(mode(state, T0 + 8_000)).toBe('headKeepers');
    expect(mode(state, T0 + 15_999)).toBe('headKeepers');
    expect(mode(state, T0 + 16_000)).toBe('joining');
  });

  it('starts on the instructions again when the session enters the lobby', () => {
    const idle = withSession('idle', { headKeepers });
    const lobby = feed([sessionState('lobby')], T0 + 13_000, idle);
    expect(presenter.present(lobby, T0 + 13_000).contentZone).toMatchObject({ mode: 'joining', lobby: true });
    expect(mode(lobby, T0 + 20_999)).toBe('joining');
    expect(mode(lobby, T0 + 21_000)).toBe('headKeepers');
  });

  it('keeps its page when a fresh snapshot of the same state arrives', () => {
    const idle = withSession('idle', { headKeepers });
    const reconnected = feed([{ type: 'state.snapshot', snapshot: snapshot({ headKeepers }) }], T0 + 9_000, idle);
    expect(mode(reconnected, T0 + 9_000)).toBe('headKeepers');
  });

  it('alternates the session result and the head keepers in summary, starting on the result', () => {
    const intermission = withSession('intermission', { headKeepers });
    const summary = feed(
      [
        { type: 'session.result', result: sessionResult },
        sessionState('summary'),
        {
          type: 'headKeepers.updated',
          headKeepers: { ...headKeepers, 4: { userId: 'u4', nickname: 'Binh', correctAnswers: 2 } },
        },
      ],
      T0 + 30_000,
      intermission,
    );
    expect(mode(summary, T0 + 30_000)).toBe('summary');
    expect(presenter.present(summary, T0 + 38_000).contentZone).toMatchObject({
      mode: 'headKeepers',
      lines: [{ cat: cam }, { cat: xam }, { cat: mun }, { cat: tam, keeper: { nickname: 'Binh', correctAnswers: 2 } }],
    });
    expect(mode(summary, T0 + 46_000)).toBe('summary');
  });

  it('never shows the head keepers while the host pauses the lobby', () => {
    const paused = withSession('lobby', { headKeepers }, true);
    expect(mode(paused, T0 + 8_000)).toBe('paused');
  });
});

describe('stage presenter: paused', () => {
  it.each(['idle', 'lobby', 'answering', 'reveal', 'celebrate', 'intermission', 'summary'] as const)(
    'shows the pause message when paused in %s',
    (state) => {
      const view = presenter.present(withSession(state, { round: round() }, true), T0);
      expect(view.contentZone).toEqual({ mode: 'paused' });
    },
  );

  it('plays the care actions core sends while paused (core shows the other cats idle)', () => {
    const state = feed(
      [{ type: 'cat.play', catId: 2, state: 'eat', outfitId: 'default', itemId: 'food-kibble' }],
      T0,
      withSession('answering', { round: round() }, true),
    );
    const tiles = presenter.present(state, T0).catTiles;
    expect(tiles.map((t) => t.play)).toEqual(['idle', 'eat', 'idle', 'idle']);
    expect(tiles[1]?.clip).toBe('/assets/cats/2/default/eat.webm');
  });

  it('returns to the session state and the cats to their clips when the host resumes', () => {
    const state = feed(
      [
        { type: 'cat.play', catId: 2, state: 'dance', outfitId: 'default', itemId: null },
        {
          type: 'session.state',
          session: { state: 'intermission', roundNumber: 3, autoAdvance: true, paused: false },
        },
      ],
      T0,
      withSession('intermission', {}, true),
    );
    const view = presenter.present(state, T0);
    expect(view.contentZone.mode).toBe('leaderboard');
    expect(view.catTiles.map((t) => t.play)).toEqual(['idle', 'dance', 'idle', 'idle']);
  });
});

describe('stage presenter: header', () => {
  it('counts rounds from the session, with no counter before the first round', () => {
    const lobby = feed([
      {
        type: 'state.snapshot',
        snapshot: snapshot({
          session: { state: 'lobby', roundNumber: 0, autoAdvance: true, paused: false },
        }),
      },
    ]);
    expect(presenter.present(lobby, T0).header.roundNumber).toBeNull();

    const second = feed(
      [
        {
          type: 'session.state',
          session: { state: 'answering', roundNumber: 2, autoAdvance: true, paused: false },
        },
      ],
      T0,
      lobby,
    );
    expect(presenter.present(second, T0).header.roundNumber).toBe(2);
  });

  it('draws nothing but a blank stage before the first snapshot', () => {
    const view = presenter.present(presenter.initial, T0);
    expect(view.header.roundNumber).toBeNull();
    expect(view.contentZone).toEqual({ mode: 'blank' });
    expect(view.catTiles).toEqual([]);
  });
});

describe('stage presenter: cat tiles', () => {
  it('shows each cat with its team size and the clip state core asked for', () => {
    const state = feed(
      [
        { type: 'teams.updated', teams: CAT_IDS.map((catId) => ({ catId, members: catId * 2 })) },
        { type: 'cat.play', catId: 2, state: 'dance', outfitId: 'default', itemId: null },
      ],
      T0,
      withSession('celebrate'),
    );
    const tiles = presenter.present(state, T0).catTiles;
    expect(tiles.map((t) => [t.cat.name, t.members, t.play])).toEqual([
      ['Cam', 2, 'idle'],
      ['Xam', 4, 'dance'],
      ['Mun', 6, 'idle'],
      ['Tam', 8, 'idle'],
    ]);
  });
  it('plays the idle clip of each cat in its outfit until core asks for another state', () => {
    const tiles = presenter.present(withSession('idle'), T0).catTiles;
    expect(tiles.map((t) => t.clip)).toEqual([
      '/assets/cats/1/default/idle.webm',
      '/assets/cats/2/default/idle.webm',
      '/assets/cats/3/default/idle.webm',
      '/assets/cats/4/default/idle.webm',
    ]);
  });

  it('switches each cat to the clip of its round result state', () => {
    const state = feed(
      [
        { type: 'cat.play', catId: 1, state: 'sad', outfitId: 'default', itemId: null },
        { type: 'cat.play', catId: 2, state: 'dance', outfitId: 'default', itemId: null },
        { type: 'cat.play', catId: 3, state: 'sad', outfitId: 'default', itemId: null },
      ],
      T0,
      withSession('celebrate'),
    );
    expect(presenter.present(state, T0).catTiles.map((t) => t.clip)).toEqual([
      '/assets/cats/1/default/sad.webm',
      '/assets/cats/2/default/dance.webm',
      '/assets/cats/3/default/sad.webm',
      '/assets/cats/4/default/idle.webm',
    ]);
  });

  it('falls back to the idle clip for a state no outfit of the cat has a clip for', () => {
    const state = feed(
      [{ type: 'cat.play', catId: 4, state: 'sad', outfitId: 'default', itemId: null }],
      T0,
      withSession('celebrate'),
    );
    expect(presenter.present(state, T0).catTiles[3]?.clip).toBe('/assets/cats/4/default/idle.webm');
  });

  it('plays the clip of the outfit a cat.play names', () => {
    const state = feed(
      [{ type: 'cat.play', catId: 2, state: 'dance', outfitId: 'outfit-a', itemId: null }],
      T0,
      withSession('celebrate'),
    );
    expect(presenter.present(state, T0).catTiles[1]?.clip).toBe('/assets/cats/2/outfit-a/dance.webm');
  });

  it("plays the default outfit's clip for a state the cat's outfit has no clip for", () => {
    const xam = cat({ id: 2, name: 'Xam', color: '#222222', outfitId: 'outfit-a' });
    const [defaultOutfit, outfitA] = xam.outfits;
    // Outfit A has no sad clip of its own (as with care clips, which only the default outfit has).
    xam.outfits = [defaultOutfit!, { ...outfitA!, states: ['idle', 'dance'] }];
    const base = withSession('celebrate', { cats: [cat({ id: 1, name: 'Cam', color: '#111111' }), xam] });
    const sad = feed([{ type: 'cat.play', catId: 2, state: 'sad', outfitId: 'outfit-a', itemId: null }], T0, base);
    expect(presenter.present(sad, T0).catTiles[1]?.clip).toBe('/assets/cats/2/default/sad.webm');
    const dance = feed([{ type: 'cat.play', catId: 2, state: 'dance', outfitId: 'outfit-a', itemId: null }], T0, base);
    expect(presenter.present(dance, T0).catTiles[1]?.clip).toBe('/assets/cats/2/outfit-a/dance.webm');
  });

  it.each([
    ['eat', '/assets/cats/1/default/eat.webm'],
    ['play', '/assets/cats/1/default/play.webm'],
    ['groom', '/assets/cats/1/default/groom.webm'],
  ] as const)('plays the %s care clip of the default outfit', (state, clip) => {
    const fed = feed(
      [{ type: 'cat.play', catId: 1, state, outfitId: 'default', itemId: 'food-kibble' }],
      T0,
      withSession('intermission'),
    );
    expect(presenter.present(fed, T0).catTiles[0]).toMatchObject({ play: state, clip });
  });

  it("shows the care action's item picture on the cat's tile while it plays, and nothing after", () => {
    const eating = feed(
      [{ type: 'cat.play', catId: 2, state: 'eat', outfitId: 'default', itemId: 'food-salmon' }],
      T0,
      withSession('answering', { round: round() }),
    );
    expect(presenter.present(eating, T0).catTiles.map((t) => t.prop)).toEqual([
      null,
      { itemId: 'food-salmon', url: '/assets/items/food-salmon.png' },
      null,
      null,
    ]);

    const done = feed(
      [{ type: 'cat.play', catId: 2, state: 'idle', outfitId: 'default', itemId: null }],
      T0 + 4_000,
      eating,
    );
    expect(presenter.present(done, T0 + 4_000).catTiles.map((t) => t.prop)).toEqual([null, null, null, null]);
  });

  it('shows the item of each care action in turn', () => {
    const playing = feed(
      [
        { type: 'cat.play', catId: 1, state: 'play', outfitId: 'default', itemId: 'toy-yarn' },
        { type: 'cat.play', catId: 1, state: 'groom', outfitId: 'default', itemId: 'grooming-spa' },
      ],
      T0,
      withSession('intermission'),
    );
    expect(presenter.present(playing, T0).catTiles[0]?.prop?.itemId).toBe('grooming-spa');
  });

  it('shows a care action joined mid-way from the snapshot with its item', () => {
    const state = withSession('lobby', {
      catPlay: { 1: 'idle', 2: 'idle', 3: 'groom', 4: 'idle' },
      catItems: { 1: null, 2: null, 3: 'grooming-bubble-bath', 4: null },
    });
    expect(presenter.present(state, T0).catTiles[2]?.prop).toEqual({
      itemId: 'grooming-bubble-bath',
      url: '/assets/items/grooming-bubble-bath.png',
    });
  });

  it("shows no item picture while the cats dance for a room event: the room event's item is no prop", () => {
    const dancing = feed(
      CAT_IDS.map((catId) => ({
        type: 'cat.play' as const,
        catId,
        state: 'dance' as const,
        outfitId: 'default',
        itemId: 'room-disco',
      })),
      T0,
      withSession('idle'),
    );
    expect(presenter.present(dancing, T0).catTiles.map((t) => t.prop)).toEqual([null, null, null, null]);
  });

  it('shows no item picture through the celebration, the summary and a level-up clip', () => {
    const eating = feed(
      [{ type: 'cat.play', catId: 1, state: 'eat', outfitId: 'default', itemId: 'food-pate' }],
      T0,
      withSession('reveal', { round: round() }),
    );
    // Core holds the care action through the celebration: the cat shows its game state.
    const celebrating = feed(
      [
        { type: 'session.state', session: { state: 'celebrate', roundNumber: 3, autoAdvance: true, paused: false } },
        { type: 'cat.play', catId: 1, state: 'dance', outfitId: 'default', itemId: null },
      ],
      T0 + 1_000,
      eating,
    );
    expect(presenter.present(celebrating, T0 + 1_000).catTiles[0]?.prop).toBeNull();

    // A snapshot still naming an item does not put a prop over the level-up clip.
    const levelingUp = feed(
      [{ type: 'cat.levelup', catId: 1, level: 2, outfitId: null }],
      T0,
      withSession('summary', {
        catPlay: { 1: 'eat', 2: 'idle', 3: 'idle', 4: 'idle' },
        catItems: { 1: 'food-pate', 2: null, 3: null, 4: null },
      }),
    );
    expect(presenter.present(levelingUp, T0 + 1_000).catTiles[0]).toMatchObject({ levelUp: true, prop: null });
  });

  it("borrows the default outfit's care clips for a cat in an unlocked outfit", () => {
    const xam = cat({ id: 2, name: 'Xam', color: '#222222', level: 7, outfitId: 'outfit-c' });
    const base = withSession('answering', { cats: [cat({ id: 1, name: 'Cam', color: '#111111' }), xam] });
    const fed = feed(
      [{ type: 'cat.play', catId: 2, state: 'groom', outfitId: 'outfit-c', itemId: 'grooming-petting' }],
      T0,
      base,
    );
    expect(presenter.present(fed, T0).catTiles[1]?.clip).toBe('/assets/cats/2/default/groom.webm');
  });

  it("draws each tile's border from the outfit the cat wears: a colour, or a gradient", () => {
    const state = withSession('idle', {
      cats: [
        cat({ id: 1, name: 'Cam', color: '#111111' }),
        cat({ id: 2, name: 'Xam', color: '#222222', level: 2, outfitId: 'outfit-a' }),
        cat({ id: 3, name: 'Mun', color: '#333333', level: 7, outfitId: 'outfit-c' }),
      ],
    });
    expect(presenter.present(state, T0).catTiles.map((t) => [t.cat.id, t.border])).toEqual([
      [1, { kind: 'solid', color: '#111111' }],
      [2, { kind: 'solid', color: '#CBD5E1' }],
      [3, { kind: 'gradient', colors: ['#F59E0B', '#EC4899', '#8B5CF6'] }],
    ]);
  });

  it('switches the tile border when core dresses the cat in a new outfit', () => {
    const before = withSession('idle');
    const dressed = cat({ id: 1, name: 'Cam', color: '#111111', level: 2, outfitId: 'outfit-a' });
    const after = feed([{ type: 'cats.updated', cats: [dressed, ...before.snapshot!.cats.slice(1)] }], T0, before);
    expect(presenter.present(before, T0).catTiles[0]?.border).toEqual({ kind: 'solid', color: '#111111' });
    expect(presenter.present(after, T0).catTiles[0]).toMatchObject({
      border: { kind: 'solid', color: '#CBD5E1' },
      clip: '/assets/cats/1/outfit-a/idle.webm',
    });
  });

  it("shows each cat's level and its progress from this level's start to the next", () => {
    const state = withSession('idle', {
      cats: [
        cat({ id: 1, name: 'Cam', color: '#111111' }),
        // Level 2 runs from 1415 to 2599 EXP: 2007 is halfway.
        cat({ id: 2, name: 'Xam', color: '#222222', level: 2, exp: 2007, levelStartExp: 1415, nextLevelExp: 2599 }),
        cat({ id: 3, name: 'Mun', color: '#333333', level: 3, exp: 2599, levelStartExp: 2599, nextLevelExp: 4000 }),
        cat({ id: 4, name: 'Tam', color: '#444444', level: 3, exp: 3650, levelStartExp: 2600, nextLevelExp: 4000 }),
      ],
    });
    expect(presenter.present(state, T0).catTiles.map((t) => [t.cat.level, t.levelProgress])).toEqual([
      [1, 0],
      [2, 0.5],
      [3, 0],
      [3, 0.75],
    ]);
  });

  it('shows how many team members answered during the answer window, and no round score', () => {
    const state = feed(
      [{ type: 'round.tick', roundId: 'r1', answeredByTeam: { 1: 3, 2: 0, 3: 1, 4: 7 } }],
      T0,
      withSession('answering', { round: round() }),
    );
    expect(presenter.present(state, T0).catTiles.map((t) => [t.answered, t.roundScore])).toEqual([
      [3, null],
      [0, null],
      [1, null],
      [7, null],
    ]);
  });

  it.each(['reveal', 'celebrate'] as const)(
    "shows each team's round score in %s instead of the answered count",
    (session) => {
      const scored = { ...result, teamScores: { 1: 15, 2: 0, 3: 4.5, 4: 0 } };
      const state = withSession(session, { round: round({ result: scored }) });
      expect(presenter.present(state, T0).catTiles.map((t) => [t.answered, t.roundScore])).toEqual([
        [null, 15],
        [null, 0],
        [null, 4.5],
        [null, 0],
      ]);
    },
  );

  it.each(['idle', 'lobby', 'intermission', 'summary'] as const)(
    'shows neither answered counts nor round scores in %s',
    (session) => {
      const tiles = presenter.present(withSession(session), T0).catTiles;
      expect(tiles.map((t) => [t.answered, t.roundScore])).toEqual(CAT_IDS.map(() => [null, null]));
    },
  );
});

describe('stage presenter: level-up clips', () => {
  /** The host ended the session: cat 1 (still dancing from the last round) and cat 3 level up. */
  function sessionEndedWithLevelUps(): PresenterState {
    const inSummary = feed([
      {
        type: 'state.snapshot',
        snapshot: snapshot({
          session: { state: 'summary', roundNumber: 3, autoAdvance: true, paused: false },
          catPlay: { 1: 'dance', 2: 'sad', 3: 'idle', 4: 'idle' },
        }),
      },
    ]);
    // Core sends the level-ups back to back; the second can land a moment after the first.
    const first = feed([{ type: 'cat.levelup', catId: 1, level: 2, outfitId: null }], T0, inSummary);
    return feed([{ type: 'cat.levelup', catId: 3, level: 4, outfitId: null }], T0 + 5, first);
  }

  const clips = (state: PresenterState, now: number) =>
    presenter.present(state, now).catTiles.map((t) => [t.levelUp, t.clip]);

  it('plays the level-up clip of every cat that levelled up, all starting together', () => {
    expect(clips(sessionEndedWithLevelUps(), T0 + 10)).toEqual([
      [true, '/assets/cats/1/levelup.webm'],
      [false, '/assets/cats/2/default/sad.webm'],
      [true, '/assets/cats/3/levelup.webm'],
      [false, '/assets/cats/4/default/idle.webm'],
    ]);
  });

  it('plays the level-up clip once, then every cat returns to its play state at the same moment', () => {
    const state = sessionEndedWithLevelUps();
    expect(clips(state, T0 + 3_999).map(([levelUp]) => levelUp)).toEqual([true, false, true, false]);
    expect(clips(state, T0 + 4_000)).toEqual([
      [false, '/assets/cats/1/default/dance.webm'],
      [false, '/assets/cats/2/default/sad.webm'],
      [false, '/assets/cats/3/default/idle.webm'],
      [false, '/assets/cats/4/default/idle.webm'],
    ]);
  });

  it('plays the level-up clip again for the level-ups of a later session', () => {
    const later = feed([{ type: 'cat.levelup', catId: 3, level: 5, outfitId: null }], T0 + 60_000, sessionEndedWithLevelUps());
    expect(clips(later, T0 + 61_000).map(([levelUp]) => levelUp)).toEqual([false, false, true, false]);
    expect(clips(later, T0 + 64_000).map(([levelUp]) => levelUp)).toEqual([false, false, false, false]);
  });

  it('plays no level-up clip while the host pauses, only the clips core asks for', () => {
    const paused = feed(
      [
        { type: 'session.state', session: { state: 'summary', roundNumber: 3, autoAdvance: true, paused: true } },
        { type: 'cat.play', catId: 1, state: 'idle', outfitId: 'default', itemId: null },
        { type: 'cat.play', catId: 2, state: 'idle', outfitId: 'default', itemId: null },
      ],
      T0 + 10,
      sessionEndedWithLevelUps(),
    );
    expect(clips(paused, T0 + 20)).toEqual([
      [false, '/assets/cats/1/default/idle.webm'],
      [false, '/assets/cats/2/default/idle.webm'],
      [false, '/assets/cats/3/default/idle.webm'],
      [false, '/assets/cats/4/default/idle.webm'],
    ]);
  });

  /**
   * The host ended the session: Cam (dancing) reaches level 2 and Mun level 7,
   * each unlocking an outfit, and Xam reaches level 3, which unlocks none. Core
   * sends the level-ups, then the new outfits.
   */
  function sessionEndedWithOutfitUnlocks(): PresenterState {
    const inSummary = feed([
      {
        type: 'state.snapshot',
        snapshot: snapshot({
          session: { state: 'summary', roundNumber: 3, autoAdvance: true, paused: false },
          cats: [
            cat({ id: 1, name: 'Cam', color: '#111111', level: 2 }),
            cat({ id: 2, name: 'Xam', color: '#222222', level: 3, outfitId: 'outfit-a' }),
            cat({ id: 3, name: 'Mun', color: '#333333', level: 7, outfitId: 'outfit-a' }),
            cat({ id: 4, name: 'Tam', color: '#444444', states: ['idle', 'dance'] }),
          ],
          catPlay: { 1: 'dance', 2: 'sad', 3: 'sad', 4: 'idle' },
        }),
      },
    ]);
    const levelUps = feed(
      [
        { type: 'cat.levelup', catId: 1, level: 2, outfitId: 'outfit-a' },
        { type: 'cat.levelup', catId: 2, level: 3, outfitId: null },
      ],
      T0,
      inSummary,
    );
    return feed(
      [
        { type: 'cat.levelup', catId: 3, level: 7, outfitId: 'outfit-c' },
        { type: 'cat.outfit', catId: 1, outfitId: 'outfit-a' },
        { type: 'cat.outfit', catId: 3, outfitId: 'outfit-c' },
      ],
      T0 + 5,
      levelUps,
    );
  }

  const looks = (state: PresenterState, now: number) =>
    presenter.present(state, now).catTiles.map((t) => [t.clip, t.border]);

  it('plays the level-up clip in the old outfit, then shows the cat in its new outfit and border', () => {
    const state = sessionEndedWithOutfitUnlocks();
    expect(looks(state, T0 + 3_999)).toEqual([
      ['/assets/cats/1/levelup.webm', { kind: 'solid', color: '#111111' }],
      ['/assets/cats/2/levelup.webm', { kind: 'solid', color: '#CBD5E1' }],
      ['/assets/cats/3/levelup.webm', { kind: 'solid', color: '#CBD5E1' }],
      ['/assets/cats/4/default/idle.webm', { kind: 'solid', color: '#444444' }],
    ]);
    // All three clips end together; the unlocking cats appear in their new outfits at that moment.
    expect(looks(state, T0 + 4_000)).toEqual([
      ['/assets/cats/1/outfit-a/dance.webm', { kind: 'solid', color: '#CBD5E1' }],
      ['/assets/cats/2/outfit-a/sad.webm', { kind: 'solid', color: '#CBD5E1' }],
      ['/assets/cats/3/outfit-c/sad.webm', { kind: 'gradient', colors: ['#F59E0B', '#EC4899', '#8B5CF6'] }],
      ['/assets/cats/4/default/idle.webm', { kind: 'solid', color: '#444444' }],
    ]);
  });

  it('plays no level-up clip before any cat levels up', () => {
    const tiles = presenter.present(withSession('summary'), T0).catTiles;
    expect(tiles.map((t) => t.levelUp)).toEqual([false, false, false, false]);
  });
});

const kibble = { id: 'food-kibble', category: 'food', tier: 1, name: 'hạt khô' } as const;
const yarn = { id: 'toy-yarn', category: 'toy', tier: 1, name: 'cuộn len' } as const;
const spa = { id: 'grooming-spa', category: 'grooming', tier: 4, name: 'spa' } as const;
const fishRain = { id: 'room-fish-rain', category: 'roomEvent', name: 'Mưa cá', effect: 'fishRain' } as const;

const giftReceived = (
  nickname: string,
  catId: 1 | 2 | 3 | 4 | null,
  item: Extract<StageEvent, { type: 'gift.received' }>['item'],
): StageEvent => ({ type: 'gift.received', userId: `id-${nickname}`, nickname, catId, item });

/** Every toast's text and kind, shown or queued, oldest first. */
const allToasts = (state: PresenterState, now = T0) => {
  const { visible, queued } = presenter.present(state, now).toasts;
  return [...visible, ...queued].map(({ kind, text }) => ({ kind, text }));
};

const joined = (nickname: string, catId: 1 | 2 | 3 | 4 = 1, switched = false): StageEvent => ({
  type: 'team.joined',
  userId: `id-${nickname}`,
  nickname,
  catId,
  switched,
});

const texts = (state: PresenterState, now: number) =>
  presenter.present(state, now).toasts.visible.map((t) => t.text);

describe('stage presenter: room-event effect', () => {
  const roomEvent = (overrides: Partial<RoomEventView> = {}): RoomEventView => ({
    id: 1,
    itemId: 'room-fish-rain',
    effect: 'fishRain',
    startedAt: T0,
    endsAt: T0 + 8_000,
    ...overrides,
  });

  it('shows no effect until a room event starts', () => {
    expect(presenter.present(withSession('answering'), T0).roomEffect).toBeNull();
  });

  it('plays the effect from the start of the room event for exactly its length', () => {
    const state = feed([{ type: 'roomEvent.started', roomEvent: roomEvent() }], T0, withSession('answering'));

    const effect = { id: 1, kind: 'fishRain', startedAt: T0, endsAt: T0 + 8_000, pictures: ['/assets/effects/fish.png'] };
    expect(presenter.present(state, T0).roomEffect).toEqual(effect);
    expect(presenter.present(state, T0 + 7_999).roomEffect).toEqual(effect);
    expect(presenter.present(state, T0 + 8_000).roomEffect).toBeNull();
  });

  it('draws confetti and the food pictures for a buffet, and shapes only for disco', () => {
    const buffet = feed(
      [{ type: 'roomEvent.started', roomEvent: roomEvent({ itemId: 'room-buffet', effect: 'buffet' }) }],
      T0,
      withSession('intermission'),
    );
    expect(presenter.present(buffet, T0).roomEffect?.pictures).toEqual([
      '/assets/effects/confetti.png',
      '/assets/items/food-kibble.png',
      '/assets/items/food-salmon.png',
    ]);

    const disco = feed(
      [{ type: 'roomEvent.started', roomEvent: roomEvent({ itemId: 'room-disco', effect: 'disco' }) }],
      T0,
      withSession('intermission'),
    );
    expect(presenter.present(disco, T0).roomEffect).toMatchObject({ kind: 'disco', pictures: [] });
  });

  it('stops the effect when the dance is cut short', () => {
    const state = feed(
      [
        { type: 'roomEvent.started', roomEvent: roomEvent() },
        { type: 'roomEvent.ended', id: 1 },
      ],
      T0 + 1_000,
      withSession('reveal'),
    );
    expect(presenter.present(state, T0 + 1_000).roomEffect).toBeNull();
  });

  it('plays the effect of a room event already dancing when the stage connects', () => {
    const state = withSession('idle', { roomEvent: roomEvent({ startedAt: T0 - 3_000, endsAt: T0 + 5_000 }) });
    expect(presenter.present(state, T0 + 4_999).roomEffect).toMatchObject({ id: 1, kind: 'fishRain' });
    expect(presenter.present(state, T0 + 5_000).roomEffect).toBeNull();
  });
});

describe('stage presenter: toasts', () => {
  it('shows a team join for the configured time, then drops it', () => {
    const state = feed([joined('Lan')], T0, withSession('lobby'));
    expect(presenter.present(state, T0).toasts).toEqual({
      visible: [expect.objectContaining({ kind: 'join', text: 'Lan vào đội Cam' })],
      queued: [],
    });
    expect(texts(state, T0 + 2_999)).toEqual(['Lan vào đội Cam']);
    expect(texts(state, T0 + 3_000)).toEqual([]);
  });

  it('shows at most three toasts, queues the rest and shows them as earlier ones expire', () => {
    let state = withSession('lobby');
    state = presenter.receive(state, joined('A'), T0);
    state = presenter.receive(state, joined('B'), T0 + 500);
    state = presenter.receive(state, joined('C'), T0 + 1_000);
    state = presenter.receive(state, joined('D'), T0 + 1_500);
    state = presenter.receive(state, joined('E'), T0 + 1_600);

    const at = (now: number) => {
      const { visible, queued } = presenter.present(state, now).toasts;
      return [visible.map((t) => t.text[0]).join(''), queued.map((t) => t.text[0]).join('')];
    };
    expect(at(T0 + 1_600)).toEqual(['ABC', 'DE']);
    // A expires at 3 s and D takes its slot; D is then shown for its full 3 s.
    expect(at(T0 + 3_000)).toEqual(['BCD', 'E']);
    expect(at(T0 + 3_500)).toEqual(['CDE', '']);
    expect(at(T0 + 5_999)).toEqual(['DE', '']);
    expect(at(T0 + 6_000)).toEqual(['E', '']);
    expect(at(T0 + 6_500)).toEqual(['', '']);
  });

  it('shows a toast that arrives after the queue drained straight away', () => {
    let state = withSession('lobby');
    for (const name of ['A', 'B', 'C', 'D']) state = presenter.receive(state, joined(name), T0);
    state = presenter.receive(state, joined('E'), T0 + 10_000);
    expect(texts(state, T0 + 10_000)).toEqual(['E vào đội Cam']);
    expect(texts(state, T0 + 12_999)).toEqual(['E vào đội Cam']);
  });

  it('keeps at most six toasts waiting, dropping the oldest waiting gift toast for a new one', () => {
    // Three shown, then six waiting: a full queue.
    const gift = (n: string) => giftReceived(`Viewer-${n}`, 1, kibble);
    let state = feed(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map(gift), T0, withSession('lobby'));
    state = presenter.receive(state, gift('J'), T0 + 100);
    const givers = (toasts: { text: string }[]) => toasts.map((t) => /Viewer-(\w)/.exec(t.text)?.[1]).join('');
    const { visible, queued } = presenter.present(state, T0 + 100).toasts;
    expect(givers(visible)).toEqual('ABC');
    // D, the oldest waiting gift toast, is dropped for J.
    expect(givers(queued)).toEqual('EFGHIJ');
  });

  it('moves the toasts behind a dropped one up, so the queue never waits longer than six turns', () => {
    const gifts = Array.from({ length: 30 }, (_, i) => giftReceived(`V${i}`, 1, kibble));
    const state = feed(gifts, T0, withSession('lobby'));
    // Three shown now, then six more in two turns of three seconds: the strip is empty after 9 s.
    expect(presenter.present(state, T0).toasts.queued).toHaveLength(6);
    expect(allToasts(state, T0 + 6_000).map((t) => t.text)).toEqual([
      'Cam được ăn hạt khô của bạn V27',
      'V28 mời Cam một phần hạt khô',
      'Cam đang thưởng thức hạt khô từ V29',
    ]);
    expect(allToasts(state, T0 + 9_000)).toEqual([]);
  });

  it('never drops a level-up or team join toast; a gift toast gives way to them', () => {
    let state = withSession('summary');
    const gifts = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((n) => giftReceived(n, 1, kibble));
    state = feed(gifts, T0, state);
    state = feed(
      [
        { type: 'cat.levelup', catId: 1, level: 2, outfitId: 'outfit-a' },
        joined('Lan', 2),
        { type: 'cat.levelup', catId: 3, level: 3, outfitId: null },
      ],
      T0 + 100,
      state,
    );
    const queued = presenter.present(state, T0 + 100).toasts.queued.map((t) => t.kind);
    expect(queued).toEqual(['gift', 'gift', 'gift', 'levelUp', 'join', 'levelUp']);
  });

  it('still accepts level-up and join toasts when every waiting toast is one, and drops a new gift toast', () => {
    let state = withSession('summary');
    state = feed(
      Array.from({ length: 9 }, (_, i) => joined(`P${i}`)),
      T0,
      state,
    );
    state = feed(
      [{ type: 'cat.levelup', catId: 1, level: 2, outfitId: null }, giftReceived('Lan', 1, kibble)],
      T0 + 100,
      state,
    );
    const queued = presenter.present(state, T0 + 100).toasts.queued.map((t) => t.kind);
    expect(queued).toEqual(['join', 'join', 'join', 'join', 'join', 'join', 'levelUp']);
  });

  it('drops waiting follow toasts like gift toasts', () => {
    let state = feed(
      Array.from({ length: 9 }, (_, i) => ({ type: 'viewer.followed', userId: `u${i}`, nickname: `F${i}` }) as const),
      T0,
      withSession('lobby'),
    );
    state = presenter.receive(state, joined('Lan'), T0 + 100);
    const { queued } = presenter.present(state, T0 + 100).toasts;
    expect(queued.map((t) => t.text)).toEqual([
      'F4 vừa theo dõi kênh',
      'F5 vừa theo dõi kênh',
      'F6 vừa theo dõi kênh',
      'F7 vừa theo dõi kênh',
      'F8 vừa theo dõi kênh',
      'Lan vào đội Cam',
    ]);
  });

  it.each<[string, StageEvent, string, string]>([
    ['team switch', joined('Lan', 2, true), 'switch', 'Lan chuyển sang đội Xam'],
    [
      'follow',
      { type: 'viewer.followed', userId: 'u1', nickname: 'Lan' },
      'follow',
      'Lan vừa theo dõi kênh',
    ],
    [
      'gift',
      { type: 'toast', kind: 'gift', text: 'Lan tặng Rose x3' },
      'gift',
      'Lan tặng Rose x3',
    ],
    ['other core toast', { type: 'toast', kind: 'info', text: 'Xin chào' }, 'info', 'Xin chào'],
    [
      '!diem reply',
      { type: 'player.score', userId: 'u1', nickname: 'Lan', catId: 2, points: 45, rank: 3 },
      'score',
      'Lan · Đội Xam · 45 điểm · hạng 3',
    ],
    [
      'team reminder',
      { type: 'team.reminder', nicknames: ['An', 'Binh'], others: 2 },
      'reminder',
      'An, Binh và 2 bạn khác: comment 1–4 để vào đội nhé',
    ],
    ['level-up line', { type: 'cat.levelup', catId: 3, level: 4, outfitId: null }, 'levelUp', 'Mun lên cấp 4!'],
    [
      'level-up line that unlocks an outfit',
      { type: 'cat.levelup', catId: 3, level: 4, outfitId: 'outfit-b' },
      'levelUp',
      'Mun lên cấp 4, mặc đồ mới!',
    ],
  ])('shows a %s as a toast', (_name, event, kind, text) => {
    const state = feed([event], T0, withSession('summary'));
    expect(presenter.present(state, T0).toasts.visible).toEqual([
      expect.objectContaining({ kind, text }),
    ]);
  });

  it.each<[string, StageEvent, string]>([
    ['team join', joined(LONG_NAME), `${LONG_NAME_CUT} vào đội Cam`],
    [
      '!diem reply',
      { type: 'player.score', userId: 'u1', nickname: LONG_NAME, catId: 2, points: 45, rank: 3 },
      `${LONG_NAME_CUT} · Đội Xam · 45 điểm · hạng 3`,
    ],
    [
      'team reminder',
      { type: 'team.reminder', nicknames: [LONG_NAME, 'An'], others: 0 },
      `${LONG_NAME_CUT}, An: comment 1–4 để vào đội nhé`,
    ],
    [
      'follow',
      { type: 'viewer.followed', userId: 'u1', nickname: LONG_NAME },
      `${LONG_NAME_CUT} vừa theo dõi kênh`,
    ],
  ])('cuts long nicknames to 16 characters plus "…" in a %s', (_name, event, text) => {
    const state = feed([event], T0, withSession('lobby'));
    expect(texts(state, T0)).toEqual([text]);
  });

  it('shows no toast for events that carry no toast', () => {
    const state = feed(
      [
        { type: 'viewers.updated', count: 12 },
        { type: 'cat.play', catId: 1, state: 'dance', outfitId: 'default', itemId: null },
      ],
      T0,
      withSession('lobby'),
    );
    expect(presenter.present(state, T0).toasts).toEqual({ visible: [], queued: [] });
  });
});

describe('stage presenter: gift toasts', () => {
  it.each<[string, StageEvent, string]>([
    ['food', giftReceived('Lan', 1, kibble), 'Cam được ăn hạt khô của bạn Lan'],
    ['toy', giftReceived('Lan', 2, yarn), 'Xam được chơi cuộn len của bạn Lan'],
    ['grooming', giftReceived('Lan', 3, spa), 'Mun được spa nhờ bạn Lan'],
  ])('thanks the giver of a %s item, naming the cat and the item', (_name, event, text) => {
    expect(allToasts(feed([event], T0, withSession('answering')))).toEqual([{ kind: 'gift', text }]);
  });

  it('thanks the giver of a room event for the whole room', () => {
    expect(allToasts(feed([giftReceived('Lan', 2, fishRain)], T0, withSession('intermission')))).toEqual([
      { kind: 'roomEvent', text: 'Mưa cá! Cả 4 mèo cảm ơn bạn Lan' },
    ]);
  });

  it('thanks a viewer without a team and reminds them how to join', () => {
    expect(allToasts(feed([giftReceived('Lan', null, null)], T0, withSession('lobby')))).toEqual([
      { kind: 'gift', text: 'Cảm ơn bạn Lan! Comment 1–4 để vào đội nhé' },
    ]);
  });

  it('rotates the lines of each category on its own, starting over after the last', () => {
    const state = feed(
      [
        giftReceived('A', 1, kibble),
        giftReceived('B', 1, kibble),
        giftReceived('C', 2, yarn),
        giftReceived('D', 1, kibble),
        giftReceived('E', 1, kibble),
        giftReceived('F', 2, yarn),
      ],
      T0,
      withSession('lobby'),
    );
    expect(allToasts(state).map((t) => t.text)).toEqual([
      'Cam được ăn hạt khô của bạn A',
      'B mời Cam một phần hạt khô',
      'Xam được chơi cuộn len của bạn C',
      'Cam đang thưởng thức hạt khô từ D',
      'Cam được ăn hạt khô của bạn E',
      'F mang cuộn len tới cho Xam',
    ]);
  });

  it('rotates room event and no-team lines too', () => {
    const state = feed(
      [
        giftReceived('A', 1, fishRain),
        giftReceived('B', 3, fishRain),
        giftReceived('C', null, null),
        giftReceived('D', null, null),
      ],
      T0,
      withSession('lobby'),
    );
    expect(allToasts(state).map((t) => t.text)).toEqual([
      'Mưa cá! Cả 4 mèo cảm ơn bạn A',
      'B mở Mưa cá cho cả phòng!',
      'Cảm ơn bạn C! Comment 1–4 để vào đội nhé',
      'D ơi, cảm ơn bạn nhiều! Comment 1–4 để vào đội nhé',
    ]);
  });

  it.each<[string, StageEvent, string]>([
    ['care item', giftReceived(LONG_NAME, 1, kibble), `Cam được ăn hạt khô của bạn ${LONG_NAME_CUT}`],
    ['room event', giftReceived(LONG_NAME, 1, fishRain), `Mưa cá! Cả 4 mèo cảm ơn bạn ${LONG_NAME_CUT}`],
    ['no-team gift', giftReceived(LONG_NAME, null, null), `Cảm ơn bạn ${LONG_NAME_CUT}! Comment 1–4 để vào đội nhé`],
  ])('cuts a long nickname to 16 characters plus "…" in a %s toast', (_name, event, text) => {
    expect(texts(feed([event], T0, withSession('lobby')), T0)).toEqual([text]);
  });

  it('never asks for gifts in any gift line', () => {
    const lines = [
      ...(['food', 'toy', 'grooming'] as const).flatMap((category) =>
        locale.gift[category].map((line) => line('Cam', 'hạt khô', 'Lan')),
      ),
      ...locale.gift.roomEvent.map((line) => line('Mưa cá', 'Lan')),
      ...locale.gift.noTeam.map((line) => locale.gift.withJoinReminder(line('Lan'))),
    ];
    expect(lines.length).toBeGreaterThanOrEqual(11);
    for (const line of lines) {
      expect(line).not.toMatch(/tặng|quà|donate|gift|xin|hãy|nữa|thêm/i);
    }
  });
});

describe('stage presenter: debug panel', () => {
  it('lists the latest 30 live events, newest first, with the bridge and viewer count', () => {
    const events: StageEvent[] = Array.from({ length: 35 }, (_, i) => ({
      type: 'debug.event',
      event: { type: 'viewers', count: i, ts: T0 },
    }));
    const state = feed([...events, { type: 'viewers.updated', count: 7 }], T0, withSession('lobby'));
    const { debug } = presenter.present(state, T0);
    expect(debug.events).toHaveLength(30);
    expect(debug.events[0]).toEqual({ type: 'viewers', count: 34, ts: T0 });
    expect(debug.events[29]).toEqual({ type: 'viewers', count: 5, ts: T0 });
    expect(debug.bridge).toEqual({ mode: 'mock', status: 'connected' });
    expect(debug.viewers).toBe(7);
  });
});
