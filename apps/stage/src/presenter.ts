import {
  applyStageEvent,
  catClipPath,
  clipUrl,
  levelupClipPath,
  type AudioConfig,
  type BridgeView,
  type CatId,
  type CatPlayState,
  type CatView,
  type GameSnapshot,
  type LeaderboardView,
  type LiveEvent,
  type RoundView,
  type SessionResultView,
  type SfxCue,
  type StageConfig,
  type StageEvent,
  type StageEventType,
} from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { catName } from './cats';

/** Live events kept for the debug panel (a dev aid, not a game rule). */
const MAX_DEBUG_EVENTS = 30;

/** What the content zone shows for a session state that is not paused. */
export type SessionZone =
  | { mode: 'joining'; lobby: boolean }
  | { mode: 'question'; round: RoundView; secondsLeft: number }
  | { mode: 'result'; round: RoundView }
  | { mode: 'leaderboard'; leaderboard: LeaderboardView }
  | { mode: 'summary'; result: SessionResultView }
  /** A state whose data has not arrived yet; nothing is drawn. */
  | { mode: 'blank' };

/** What the content zone shows: the pause message over the session state's own zone. */
export type ContentZone = SessionZone | { mode: 'paused'; behind: SessionZone };

/** Everything the overlay draws at one moment. */
export interface StageView {
  header: {
    /** The current or last round of the session; null before the first round. */
    roundNumber: number | null;
  };
  contentZone: ContentZone;
  catTiles: CatTileView[];
  toasts: {
    /** Oldest first, so the newest is drawn last (at the bottom of the strip). */
    visible: ToastView[];
    /** Waiting for a free slot, in the order they will be shown. */
    queued: ToastView[];
  };
  audio: AudioView;
  /** For the debug panel. */
  debug: {
    /** Newest first. */
    events: LiveEvent[];
    bridge: BridgeView | undefined;
    viewers: number;
  };
}

/** What the stage's audio player should be doing; SFX cues come from `takeCues`. */
export interface AudioView {
  /** The background music loop plays. */
  music: boolean;
  /** 0–1; multiplies the music's and every cue's own volume. */
  masterVolume: number;
}

/** Which notice a toast carries; drives its look. */
export type ToastKind = 'join' | 'switch' | 'follow' | 'gift' | 'info' | 'score' | 'reminder' | 'levelUp';

export interface ToastView {
  id: number;
  kind: ToastKind;
  text: string;
}

interface Notice extends ToastView {
  /** Epoch ms when the toast appears. */
  shownAt: number;
}

export interface CatTileView {
  cat: CatView;
  members: number;
  play: CatPlayState;
  /**
   * URL of the clip the tile plays, from the cat manifest: the level-up clip
   * while it plays, otherwise the clip for the cat's outfit and play state.
   */
  clip: string;
  /** The cat's level-up clip is playing (once, not looped). */
  levelUp: boolean;
  /** How far the cat is from its level's start (0) to its next level (1). */
  levelProgress: number;
  /** Team members who have answered, while the round's answer window is open; null otherwise. */
  answered: number | null;
  /** The team's round score once the round result is in (reveal, celebrate); null otherwise. */
  roundScore: number | null;
}

/** What the presenter remembers between events. Treat as opaque outside this module. */
export interface PresenterState {
  snapshot: GameSnapshot | undefined;
  notices: Notice[];
  nextNoticeId: number;
  debugEvents: LiveEvent[];
  /** SFX cues set off by events, waiting for `takeCues`. */
  pendingCues: SfxCue[];
  /** Type of the last event received; null before the first. */
  lastEventType: StageEventType | null;
  /** When `takeCues` last ran; null before its first call. */
  cuedUntil: number | null;
  /** The latest batch of level-ups: these cats play their level-up clip together from `startedAt`. */
  levelUps: { catIds: CatId[]; startedAt: number } | null;
}

/**
 * The stage's decision logic as pure functions: `receive` folds a StageEvent
 * into the state, `present` turns the state and the current time into what the
 * overlay draws. It owns no timers; the caller passes the time in.
 */
export function createStagePresenter(
  toastConfig: StageConfig['toasts'],
  audioConfig: Pick<AudioConfig, 'countdownTickSeconds'>,
  catClipConfig: StageConfig['catClips'],
) {
  const toastMs = toastConfig.seconds * 1000;
  const levelUpMs = catClipConfig.levelUpClipSeconds * 1000;
  const initial: PresenterState = {
    snapshot: undefined,
    notices: [],
    nextNoticeId: 1,
    debugEvents: [],
    pendingCues: [],
    lastEventType: null,
    cuedUntil: null,
    levelUps: null,
  };

  function receive(state: PresenterState, event: StageEvent, now: number): PresenterState {
    const snapshot =
      event.type === 'state.snapshot'
        ? event.snapshot
        : state.snapshot && applyStageEvent(state.snapshot, event);
    const debugEvents =
      event.type === 'debug.event'
        ? [event.event, ...state.debugEvents].slice(0, MAX_DEBUG_EVENTS)
        : state.debugEvents;
    const pendingCues = [...state.pendingCues, ...cuesFor(event, state)];
    const next = {
      ...state,
      snapshot,
      debugEvents,
      pendingCues,
      lastEventType: event.type,
      levelUps: levelUpsAfter(state, event, now, levelUpMs),
    };
    const notice = noticeFor(event, snapshot);
    if (!notice) return next;
    // Toasts are shown in arrival order, each for the same time, so a new one
    // takes the slot of the toast `maxVisible` places before it once that ends.
    const notices = state.notices.filter((n) => n.shownAt + toastMs > now);
    const blocking = notices[notices.length - toastConfig.maxVisible];
    const shownAt = blocking ? Math.max(now, blocking.shownAt + toastMs) : now;
    return {
      ...next,
      notices: [...notices, { ...notice, id: state.nextNoticeId, shownAt }],
      nextNoticeId: state.nextNoticeId + 1,
    };
  }

  function present(state: PresenterState, now: number): StageView {
    const { snapshot } = state;
    return {
      header: {
        roundNumber: snapshot?.session.roundNumber || null,
      },
      contentZone: contentZone(snapshot, now),
      catTiles: snapshot ? catTiles(snapshot, levelUpPlaying(state, now)) : [],
      toasts: {
        visible: state.notices.filter((n) => n.shownAt <= now && now < n.shownAt + toastMs).map(toView),
        queued: state.notices.filter((n) => n.shownAt > now).map(toView),
      },
      audio: audioView(snapshot),
      debug: {
        events: state.debugEvents,
        bridge: snapshot?.bridge,
        viewers: snapshot?.viewers ?? 0,
      },
    };
  }

  /** The cats whose level-up clip plays at `now`. */
  function levelUpPlaying({ levelUps }: PresenterState, now: number): ReadonlySet<CatId> {
    const playing = levelUps && levelUps.startedAt <= now && now < levelUps.startedAt + levelUpMs;
    return new Set(playing ? levelUps.catIds : []);
  }

  /**
   * The SFX cues due at `now`, each returned once: the ones events set off
   * since the last call. Call it after every `receive` and on every redraw.
   */
  function takeCues(state: PresenterState, now: number): { state: PresenterState; cues: SfxCue[] } {
    const since = state.cuedUntil ?? now;
    const ticks = countdownTickDue(state.snapshot, since, now) ? (['countdownTick'] as const) : [];
    return {
      state: { ...state, pendingCues: [], cuedUntil: now },
      cues: [...state.pendingCues, ...ticks],
    };
  }

  /**
   * Whether a countdown second starts after `since` and by `now`. Seconds missed
   * while the tab was throttled collapse into one tick.
   */
  function countdownTickDue(snapshot: GameSnapshot | undefined, since: number, now: number): boolean {
    const round = snapshot?.round;
    if (snapshot?.session.state !== 'answering' || snapshot.session.paused) return false;
    if (!round || round.result) return false;
    for (let second = 1; second <= audioConfig.countdownTickSeconds; second += 1) {
      const at = round.endsAt - second * 1000;
      if (since < at && at <= now) return true;
    }
    return false;
  }

  return { initial, receive, present, takeCues };
}

/**
 * Core sends every level-up of an ended session back to back: they form one
 * batch whose clips all start with the first, so the cats play together. A
 * level-up after the batch's clips have ended starts a new batch.
 */
function levelUpsAfter(
  state: PresenterState,
  event: StageEvent,
  now: number,
  levelUpMs: number,
): PresenterState['levelUps'] {
  if (event.type !== 'cat.levelup') return state.levelUps;
  const batch = state.levelUps;
  if (state.lastEventType === 'cat.levelup' && batch && now < batch.startedAt + levelUpMs) {
    return { ...batch, catIds: [...batch.catIds, event.catId] };
  }
  return { catIds: [event.catId], startedAt: now };
}

/** The SFX cues an event sets off, judged against the state before it. */
function cuesFor(event: StageEvent, state: PresenterState): SfxCue[] {
  const before = state.snapshot;
  switch (event.type) {
    case 'round.opened':
      // Core re-sends the open round when the host resumes; that is not a new question.
      return before?.round?.roundId === event.round.roundId ? [] : ['questionOpen'];
    case 'round.closed':
      return ['reveal'];
    case 'session.state': {
      // The winner's cat starts dancing as the session enters celebrate; a resume is not a new win.
      const entersCelebrate =
        event.session.state === 'celebrate' && before?.session.state !== 'celebrate';
      const winner = before?.round?.result?.winnerCatId ?? null;
      return entersCelebrate && winner !== null ? ['roundWinner'] : [];
    }
    case 'cat.levelup':
      // Core sends every level-up of an ended session back to back: one cue per batch.
      return state.lastEventType === 'cat.levelup' ? [] : ['levelUp'];
    default:
      return [];
  }
}

/**
 * Music plays once the stage is connected to core and while the host has it on.
 * This is the one place the host's music switch and master volume are read.
 */
function audioView(snapshot: GameSnapshot | undefined): AudioView {
  if (!snapshot) return { music: false, masterVolume: 1 };
  return { music: snapshot.audio.musicOn, masterVolume: snapshot.audio.masterVolume };
}

function contentZone(snapshot: GameSnapshot | undefined, now: number): ContentZone {
  if (!snapshot) return { mode: 'blank' };
  const zone = sessionZone(snapshot, now);
  return snapshot.session.paused ? { mode: 'paused', behind: zone } : zone;
}

function sessionZone(snapshot: GameSnapshot, now: number): SessionZone {
  const { state } = snapshot.session;
  switch (state) {
    case 'idle':
    case 'lobby':
      return { mode: 'joining', lobby: state === 'lobby' };
    case 'answering':
    case 'reveal':
    case 'celebrate': {
      const { round } = snapshot;
      if (!round) return { mode: 'blank' };
      // Until round.closed arrives the round is still shown as a question.
      if (!round.result) {
        return { mode: 'question', round, secondsLeft: secondsLeft(round.endsAt, now) };
      }
      return { mode: 'result', round };
    }
    case 'intermission':
      return { mode: 'leaderboard', leaderboard: snapshot.leaderboard };
    case 'summary':
      return snapshot.sessionResult
        ? { mode: 'summary', result: snapshot.sessionResult }
        : { mode: 'blank' };
  }
}

function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

function catTiles(snapshot: GameSnapshot, levelingUp: ReadonlySet<CatId>): CatTileView[] {
  const { round } = snapshot;
  return snapshot.cats.map((cat) => {
    const play = snapshot.catPlay[cat.id];
    const levelUp = levelingUp.has(cat.id);
    return {
      cat,
      members: snapshot.teams.find((t) => t.catId === cat.id)?.members ?? 0,
      play,
      clip: levelUp ? clipUrl(levelupClipPath(cat.id)) : clipFor(cat, play),
      levelUp,
      levelProgress: levelProgress(cat),
      // Until round.closed arrives the round is still in its answer window, as in the content zone.
      answered: round && !round.result ? round.answeredByTeam[cat.id] : null,
      roundScore: round?.result ? round.result.teamScores[cat.id] : null,
    };
  });
}

function levelProgress({ exp, levelStartExp, nextLevelExp }: CatView): number {
  const span = nextLevelExp - levelStartExp;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (exp - levelStartExp) / span));
}

/** The cat's clip for a play state; the idle clip when its manifest has no clip for that state. */
function clipFor(cat: CatView, play: CatPlayState): string {
  const state = cat.states.includes(play) ? play : 'idle';
  return clipUrl(catClipPath(cat.id, cat.outfitId, state));
}

function toView({ id, kind, text }: Notice): ToastView {
  return { id, kind, text };
}

/** The toast an event shows, if any. Cat names come from the snapshot after the event. */
function noticeFor(
  event: StageEvent,
  snapshot: GameSnapshot | undefined,
): { kind: ToastKind; text: string } | undefined {
  const name = (catId: CatView['id']) => catName(snapshot?.cats ?? [], catId);
  switch (event.type) {
    case 'team.joined':
      return event.switched
        ? { kind: 'switch', text: vi.toast.switched(event.nickname, name(event.catId)) }
        : { kind: 'join', text: vi.toast.joined(event.nickname, name(event.catId)) };
    case 'toast':
      return { kind: event.kind, text: event.text };
    case 'player.score':
      return {
        kind: 'score',
        text: vi.scoreCard(event.nickname, name(event.catId), event.points, event.rank),
      };
    case 'team.reminder':
      return { kind: 'reminder', text: vi.teamReminder(event.nicknames, event.others) };
    case 'cat.levelup':
      return { kind: 'levelUp', text: vi.toast.levelUp(name(event.catId), event.level) };
    default:
      return undefined;
  }
}

export type StagePresenter = ReturnType<typeof createStagePresenter>;
