import {
  byTeam,
  CAT_IDS,
  type GameSnapshot,
  type RoomEventView,
  type RoundResultView,
  type RoundView,
  type SessionView,
  type SfxCue,
  type StageEvent,
} from '@miu/shared';
import { describe, expect, it } from 'vitest';
import { createStagePresenter, type PresenterState } from '../src/presenter.js';

const T0 = 1_000_000;

const presenter = createStagePresenter(
  {
    toasts: { maxVisible: 3, seconds: 3, maxQueued: 6 },
    catClips: { levelUpClipSeconds: 4 },
    content: {
      pageSeconds: 8,
      nicknameMaxChars: 16,
      largePromptMaxChars: 38,
      urgentSeconds: 5,
      fastestPlayers: 3,
      leaderboardPlayers: 5,
      summaryPlayers: 3,
    },
  },
  { countdownTickSeconds: 5 },
  [],
);

function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    cats: CAT_IDS.map((id) => ({
      id,
      name: `Cat ${id}`,
      color: '#111111',
      level: 1,
      exp: 0,
      levelStartExp: 0,
      nextLevelExp: 1415,
      outfitId: 'default',
      outfits: [{ id: 'default', unlockLevel: 1, border: '#111111', states: ['idle', 'dance', 'sad'] }],
    })),
    teams: CAT_IDS.map((catId) => ({ catId, members: 0 })),
    viewers: 0,
    bridge: { mode: 'mock', status: 'connected' },
    session: session('lobby'),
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

function session(state: SessionView['state'], paused = false): SessionView {
  return { state, roundNumber: 1, autoAdvance: true, paused };
}

function round(overrides: Partial<RoundView> = {}): RoundView {
  return {
    roundId: 'r1',
    number: 1,
    prompt: 'Which cat is orange?',
    choices: ['A', 'B', 'C', 'D'],
    guessLimit: null,
    endsAt: T0 + 20_000,
    answeredByTeam: byTeam(() => 0),
    result: null,
    ...overrides,
  };
}

function result(winnerCatId: RoundResultView['winnerCatId']): RoundResultView {
  return {
    answer: 'A',
    correctPlayers: [],
    teamScores: byTeam(() => 0),
    comebackCatIds: [],
    winnerCatId,
    topPlayers: [],
  };
}

/**
 * Drives the presenter the way the stage does: every event is received and
 * then the due cues are taken at the same moment.
 */
class Stage {
  state: PresenterState = presenter.initial;

  receive(event: StageEvent, now: number): SfxCue[] {
    this.state = presenter.receive(this.state, event, now);
    return this.take(now);
  }

  take(now: number): SfxCue[] {
    const taken = presenter.takeCues(this.state, now);
    this.state = taken.state;
    return taken.cues;
  }

  /** Every cue fired while the clock runs from `from` to `to` in `stepMs` redraw ticks. */
  run(from: number, to: number, stepMs = 250): { at: number; cue: SfxCue }[] {
    const fired: { at: number; cue: SfxCue }[] = [];
    for (let now = from; now <= to; now += stepMs) {
      for (const cue of this.take(now)) fired.push({ at: now, cue });
    }
    return fired;
  }
}

function stageInLobby(now = T0): Stage {
  const stage = new Stage();
  stage.receive({ type: 'state.snapshot', snapshot: snapshot() }, now);
  return stage;
}

describe('stage presenter: SFX cues', () => {
  it('fires the question cue once when a round opens', () => {
    const stage = stageInLobby();

    expect(stage.receive({ type: 'round.opened', round: round() }, T0)).toEqual(['questionOpen']);
    expect(stage.receive({ type: 'session.state', session: session('answering') }, T0)).toEqual([]);
    expect(stage.take(T0 + 250)).toEqual([]);
  });

  it('does not replay the question cue when a paused answer window reopens', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'round.opened', round: round() }, T0);
    stage.receive({ type: 'session.state', session: session('answering', true) }, T0 + 1000);

    // Core re-sends the round with its new closing time when the host resumes.
    stage.receive({ type: 'session.state', session: session('answering') }, T0 + 9000);
    expect(stage.receive({ type: 'round.opened', round: round({ endsAt: T0 + 28_000 }) }, T0 + 9000)).toEqual(
      [],
    );
  });

  it('ticks once per second during the last five seconds of the answer window', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'round.opened', round: round({ endsAt: T0 + 20_000 }) }, T0);
    stage.receive({ type: 'session.state', session: session('answering') }, T0);

    expect(stage.run(T0 + 250, T0 + 22_000)).toEqual(
      [15_000, 16_000, 17_000, 18_000, 19_000].map((ms) => ({ at: T0 + ms, cue: 'countdownTick' })),
    );
  });

  it('stays silent while paused and ticks against the new closing time after resume', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'round.opened', round: round({ endsAt: T0 + 20_000 }) }, T0);
    stage.receive({ type: 'session.state', session: session('answering') }, T0);
    stage.receive({ type: 'session.state', session: session('answering', true) }, T0 + 16_500);

    expect(stage.run(T0 + 16_500, T0 + 30_000)).toEqual([]);

    // 3.5 seconds were left when the host paused.
    stage.receive({ type: 'session.state', session: session('answering') }, T0 + 30_000);
    stage.receive({ type: 'round.opened', round: round({ endsAt: T0 + 33_500 }) }, T0 + 30_000);
    expect(stage.run(T0 + 30_000, T0 + 34_000)).toEqual(
      [30_500, 31_500, 32_500].map((ms) => ({ at: T0 + ms, cue: 'countdownTick' })),
    );
  });

  it('plays the reveal cue when the answer window closes and the winner cue as the winner dances', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'round.opened', round: round() }, T0);
    stage.receive({ type: 'session.state', session: session('answering') }, T0);

    expect(stage.receive({ type: 'round.closed', roundId: 'r1', result: result(2) }, T0 + 20_000)).toEqual([
      'reveal',
    ]);
    expect(stage.receive({ type: 'session.state', session: session('reveal') }, T0 + 20_000)).toEqual([]);
    expect(stage.receive({ type: 'session.state', session: session('celebrate') }, T0 + 25_000)).toEqual([
      'roundWinner',
    ]);
    // Pausing and resuming the celebration is not a new win.
    stage.receive({ type: 'session.state', session: session('celebrate', true) }, T0 + 26_000);
    expect(stage.receive({ type: 'session.state', session: session('celebrate') }, T0 + 27_000)).toEqual([]);
  });

  it('plays no winner cue for a round nobody won', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'round.opened', round: round() }, T0);
    stage.receive({ type: 'round.closed', roundId: 'r1', result: result(null) }, T0 + 20_000);

    expect(stage.receive({ type: 'session.state', session: session('celebrate') }, T0 + 25_000)).toEqual([]);
  });

  it('plays the level-up cue once for a batch of cats levelling up together', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'session.state', session: session('summary') }, T0);

    const fired = [
      ...stage.receive({ type: 'cat.levelup', catId: 1, level: 2, outfitId: null }, T0),
      ...stage.receive({ type: 'cat.levelup', catId: 3, level: 4, outfitId: null }, T0 + 1),
      ...stage.receive({ type: 'cat.levelup', catId: 4, level: 2, outfitId: null }, T0 + 2),
    ];

    expect(fired).toEqual(['levelUp']);
  });

  it("plays the level-up cue again for the next session's level-ups", () => {
    const stage = stageInLobby();
    stage.receive({ type: 'cat.levelup', catId: 1, level: 2, outfitId: null }, T0);
    stage.receive({ type: 'session.state', session: session('idle') }, T0 + 60_000);

    expect(stage.receive({ type: 'cat.levelup', catId: 1, level: 3, outfitId: null }, T0 + 900_000)).toEqual(['levelUp']);
  });

  it('replays nothing for an overlay opened mid-round, then ticks the seconds still to come', () => {
    const stage = new Stage();
    const midRound = snapshot({ session: session('answering'), round: round({ endsAt: T0 + 2_500 }) });

    expect(stage.receive({ type: 'state.snapshot', snapshot: midRound }, T0)).toEqual([]);
    expect(stage.run(T0, T0 + 3_000)).toEqual(
      [500, 1_500].map((ms) => ({ at: T0 + ms, cue: 'countdownTick' })),
    );
  });
});

describe('stage presenter: room-event SFX', () => {
  const roomEvent = (id: number): RoomEventView => ({
    id,
    itemId: 'room-fish-rain',
    effect: 'fishRain',
    startedAt: T0,
    endsAt: T0 + 8_000,
  });
  const fishRain = { id: 'room-fish-rain', category: 'roomEvent', name: 'Mưa cá', effect: 'fishRain' } as const;
  const kibble = { id: 'food-kibble', category: 'food', tier: 1, name: 'hạt khô' } as const;

  it('plays the room-event cue once when the room event starts', () => {
    const stage = stageInLobby();
    // The gift itself is silent: the sound goes with the effect, when the cats start dancing.
    expect(
      stage.receive({ type: 'gift.received', userId: 'u1', nickname: 'Lan', catId: 1, item: fishRain }, T0),
    ).toEqual([]);
    expect(stage.receive({ type: 'roomEvent.started', roomEvent: roomEvent(1) }, T0)).toEqual(['roomEvent']);
    expect(stage.run(T0 + 250, T0 + 9_000)).toEqual([]);
    expect(stage.receive({ type: 'roomEvent.ended', id: 1 }, T0 + 8_000)).toEqual([]);
  });

  it('stays silent when a room event cut short starts again, and plays for the next room event', () => {
    const stage = stageInLobby();
    stage.receive({ type: 'roomEvent.started', roomEvent: roomEvent(1) }, T0);
    stage.receive({ type: 'roomEvent.ended', id: 1 }, T0 + 1_000);

    expect(stage.receive({ type: 'roomEvent.started', roomEvent: roomEvent(1) }, T0 + 9_000)).toEqual([]);
    expect(stage.receive({ type: 'roomEvent.started', roomEvent: roomEvent(2) }, T0 + 17_000)).toEqual([
      'roomEvent',
    ]);
  });

  it('never plays a sound for an ordinary gift or its care action', () => {
    const stage = stageInLobby();
    expect(
      stage.receive({ type: 'gift.received', userId: 'u1', nickname: 'Lan', catId: 1, item: kibble }, T0),
    ).toEqual([]);
    expect(
      stage.receive({ type: 'cat.play', catId: 1, state: 'eat', outfitId: 'default', itemId: 'food-kibble' }, T0),
    ).toEqual([]);
    expect(stage.run(T0 + 250, T0 + 5_000)).toEqual([]);
  });
});

describe('stage presenter: background music', () => {
  it('stays silent until core sends the first snapshot, then plays at full master volume', () => {
    expect(presenter.present(presenter.initial, T0).audio).toEqual({ musicOn: false, masterVolume: 1 });
    expect(presenter.present(stageInLobby().state, T0).audio).toEqual({ musicOn: true, masterVolume: 1 });
  });

  it('plays no music while the host has music off, and the SFX keep playing', () => {
    const stage = new Stage();
    stage.receive(
      { type: 'state.snapshot', snapshot: snapshot({ audio: { musicOn: false, masterVolume: 0.5 } }) },
      T0,
    );
    expect(presenter.present(stage.state, T0).audio).toEqual({ musicOn: false, masterVolume: 0.5 });

    expect(stage.receive({ type: 'round.opened', round: round() }, T0)).toEqual(['questionOpen']);
  });

  it('stops the music at once when the host switches it off, and follows the master volume', () => {
    const stage = stageInLobby();

    stage.receive({ type: 'audio.settings', audio: { musicOn: false, masterVolume: 1 } }, T0 + 1000);
    expect(presenter.present(stage.state, T0 + 1000).audio).toEqual({ musicOn: false, masterVolume: 1 });

    stage.receive({ type: 'audio.settings', audio: { musicOn: true, masterVolume: 0.3 } }, T0 + 2000);
    expect(presenter.present(stage.state, T0 + 2000).audio).toEqual({ musicOn: true, masterVolume: 0.3 });
  });

  it('shows viewers nothing when core warns the host that audio is blocked', () => {
    const stage = stageInLobby();
    const before = presenter.present(stage.state, T0);

    stage.receive(
      { type: 'admin.warning', warning: { kind: 'audioBlocked', text: 'host-only text' } },
      T0 + 100,
    );
    const after = presenter.present(stage.state, T0 + 100);

    expect(after.toasts).toEqual(before.toasts);
    expect(after.contentZone).toEqual(before.contentZone);
    expect(after.audio).toEqual(before.audio);
  });
});
