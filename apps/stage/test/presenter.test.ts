import {
  byTeam,
  CAT_IDS,
  type CatClipState,
  type CatView,
  type GameSnapshot,
  type RoundView,
  type SessionState,
  type StageEvent,
} from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { createStagePresenter, type PresenterState } from '../src/presenter.js';

const T0 = 1_000_000;

const toastConfig = { maxVisible: 3, seconds: 3 };

const ALL_STATES: CatClipState[] = ['idle', 'dance', 'sad'];

/** A level 1 cat with no EXP yet; level 2 starts at 1415 EXP. */
function cat(view: Pick<CatView, 'id' | 'name' | 'color'> & Partial<CatView>): CatView {
  return {
    level: 1,
    exp: 0,
    levelStartExp: 0,
    nextLevelExp: 1415,
    outfitId: 'default',
    states: ALL_STATES,
    ...view,
  };
}

function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    cats: [
      cat({ id: 1, name: 'Cam', color: '#111111' }),
      cat({ id: 2, name: 'Xam', color: '#222222' }),
      cat({ id: 3, name: 'Mun', color: '#333333' }),
      // Tam's manifest has no sad clip yet.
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
    sessionResult: null,
    unfinishedSession: null,
    warnings: [],
    audio: { musicOn: true, masterVolume: 1 },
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

const presenter = createStagePresenter(toastConfig, { countdownTickSeconds: 5 }, { levelUpClipSeconds: 4 });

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

describe('stage presenter: content zone', () => {
  it('shows joining instructions in idle and lobby', () => {
    expect(presenter.present(withSession('idle'), T0).contentZone).toEqual({
      mode: 'joining',
      lobby: false,
    });
    expect(presenter.present(withSession('lobby'), T0).contentZone).toEqual({
      mode: 'joining',
      lobby: true,
    });
  });
});

describe('stage presenter: answering', () => {
  it('shows the question with the seconds left, counted from the time passed in', () => {
    const r = round({ endsAt: T0 + 20_000 });
    const state = withSession('answering', { round: r });
    expect(presenter.present(state, T0).contentZone).toEqual({
      mode: 'question',
      round: r,
      secondsLeft: 20,
    });
    expect(presenter.present(state, T0 + 15_200).contentZone).toMatchObject({ secondsLeft: 5 });
    expect(presenter.present(state, T0 + 25_000).contentZone).toMatchObject({ secondsLeft: 0 });
  });
});

const result = {
  answer: 'A',
  correctPlayers: [{ userId: 'u1', nickname: 'Lan', catId: 1 as const, points: 15 }],
  teamScores: { 1: 15, 2: 0, 3: 0, 4: 0 },
  comebackCatIds: [],
  winnerCatId: 1 as const,
  topPlayers: [{ userId: 'u1', nickname: 'Lan', catId: 1 as const, points: 15 }],
};

describe('stage presenter: after the answer window', () => {
  it.each(['reveal', 'celebrate'] as const)('shows the round result in %s', (state) => {
    const r = round({ result });
    expect(presenter.present(withSession(state, { round: r }), T0).contentZone).toEqual({
      mode: 'result',
      round: r,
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
    expect(presenter.present(state, T0).contentZone).toEqual({
      mode: 'result',
      round: round({ result }),
    });
  });

  it('shows the leaderboard in intermission', () => {
    const leaderboard = {
      teams: [
        { catId: 1 as const, sessionScore: 15, roundsWon: 1 },
        { catId: 2 as const, sessionScore: 0, roundsWon: 0 },
        { catId: 3 as const, sessionScore: 0, roundsWon: 0 },
        { catId: 4 as const, sessionScore: 0, roundsWon: 0 },
      ],
      players: result.topPlayers,
    };
    expect(presenter.present(withSession('intermission', { leaderboard }), T0).contentZone).toEqual(
      { mode: 'leaderboard', leaderboard },
    );
  });

  it('shows the session result in summary', () => {
    const sessionResult = {
      teams: [
        { catId: 1 as const, sessionScore: 15, roundsWon: 1 },
        { catId: 2 as const, sessionScore: 0, roundsWon: 0 },
        { catId: 3 as const, sessionScore: 0, roundsWon: 0 },
        { catId: 4 as const, sessionScore: 0, roundsWon: 0 },
      ],
      winnerCatIds: [1 as const],
      players: result.topPlayers,
      rounds: 3,
    };
    expect(presenter.present(withSession('summary', { sessionResult }), T0).contentZone).toEqual({
      mode: 'summary',
      result: sessionResult,
    });
  });
});

describe('stage presenter: paused', () => {
  it.each(['idle', 'lobby', 'answering', 'reveal', 'celebrate', 'intermission', 'summary'] as const)(
    'shows the pause message when paused in %s',
    (state) => {
      const view = presenter.present(withSession(state, { round: round() }, true), T0);
      expect(view.contentZone.mode).toBe('paused');
    },
  );

  it('keeps what was on screen behind the pause message', () => {
    const r = round();
    expect(presenter.present(withSession('answering', { round: r }, true), T0).contentZone).toEqual({
      mode: 'paused',
      behind: { mode: 'question', round: r, secondsLeft: 20 },
    });
  });

  it('returns to the session state when the host resumes', () => {
    const state = feed(
      [
        {
          type: 'session.state',
          session: { state: 'intermission', roundNumber: 3, autoAdvance: true, paused: false },
        },
      ],
      T0,
      withSession('intermission', {}, true),
    );
    expect(presenter.present(state, T0).contentZone.mode).toBe('leaderboard');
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
        { type: 'cat.play', catId: 2, state: 'dance', outfitId: 'default' },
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
        { type: 'cat.play', catId: 1, state: 'sad', outfitId: 'default' },
        { type: 'cat.play', catId: 2, state: 'dance', outfitId: 'default' },
        { type: 'cat.play', catId: 3, state: 'sad', outfitId: 'default' },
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

  it('falls back to the idle clip for a state the cat manifest has no clip for', () => {
    const state = feed(
      [{ type: 'cat.play', catId: 4, state: 'sad', outfitId: 'default' }],
      T0,
      withSession('celebrate'),
    );
    expect(presenter.present(state, T0).catTiles[3]?.clip).toBe('/assets/cats/4/default/idle.webm');
  });

  it('plays the clip of the outfit a cat.play names', () => {
    const state = feed(
      [{ type: 'cat.play', catId: 2, state: 'dance', outfitId: 'ao-hoodie' }],
      T0,
      withSession('celebrate'),
    );
    expect(presenter.present(state, T0).catTiles[1]?.clip).toBe('/assets/cats/2/ao-hoodie/dance.webm');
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
    const first = feed([{ type: 'cat.levelup', catId: 1, level: 2 }], T0, inSummary);
    return feed([{ type: 'cat.levelup', catId: 3, level: 4 }], T0 + 5, first);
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
    const later = feed([{ type: 'cat.levelup', catId: 3, level: 5 }], T0 + 60_000, sessionEndedWithLevelUps());
    expect(clips(later, T0 + 61_000).map(([levelUp]) => levelUp)).toEqual([false, false, true, false]);
    expect(clips(later, T0 + 64_000).map(([levelUp]) => levelUp)).toEqual([false, false, false, false]);
  });

  it('plays no level-up clip before any cat levels up', () => {
    const tiles = presenter.present(withSession('summary'), T0).catTiles;
    expect(tiles.map((t) => t.levelUp)).toEqual([false, false, false, false]);
  });
});

const joined = (nickname: string, catId: 1 | 2 | 3 | 4 = 1, switched = false): StageEvent => ({
  type: 'team.joined',
  userId: `id-${nickname}`,
  nickname,
  catId,
  switched,
});

const texts = (state: PresenterState, now: number) =>
  presenter.present(state, now).toasts.visible.map((t) => t.text);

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

  it.each<[string, StageEvent, string, string]>([
    ['team switch', joined('Lan', 2, true), 'switch', 'Lan chuyển sang đội Xam'],
    [
      'follow',
      { type: 'toast', kind: 'follow', text: 'Lan vừa theo dõi kênh' },
      'follow',
      'Lan vừa theo dõi kênh',
    ],
    [
      'gift',
      { type: 'toast', kind: 'gift', text: 'Lan tặng Rose x3' },
      'gift',
      'Lan tặng Rose x3',
    ],
    ['other core notice', { type: 'toast', kind: 'info', text: 'Xin chào' }, 'info', 'Xin chào'],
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
    ['level-up line', { type: 'cat.levelup', catId: 3, level: 4 }, 'levelUp', 'Mun lên cấp 4!'],
  ])('shows a %s as a toast', (_name, event, kind, text) => {
    const state = feed([event], T0, withSession('summary'));
    expect(presenter.present(state, T0).toasts.visible).toEqual([
      expect.objectContaining({ kind, text }),
    ]);
  });

  it('shows no toast for events that are not notices', () => {
    const state = feed(
      [
        { type: 'viewers.updated', count: 12 },
        { type: 'cat.play', catId: 1, state: 'dance', outfitId: 'default' },
      ],
      T0,
      withSession('lobby'),
    );
    expect(presenter.present(state, T0).toasts).toEqual({ visible: [], queued: [] });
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
