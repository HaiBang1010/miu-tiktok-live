import {
  applyStageEvent,
  CARE_CLIP_STATES,
  catClipPath,
  clipUrl,
  displayLength,
  levelUpClipPath,
  type AudioConfig,
  type AudioSettings,
  type BridgeView,
  type CatId,
  type CatPlayState,
  CHOICE_LETTERS,
  type CatView,
  type ChoiceLetter,
  DEFAULT_OUTFIT_ID,
  effectPicturePath,
  type EffectPicture,
  type GameSnapshot,
  hasHeadKeeperPage,
  isRoomEvent,
  type Item,
  itemPicturePath,
  type LiveEvent,
  type PlayerResultView,
  type RoomEffect,
  ROOM_EFFECT_PICTURES,
  type RoundView,
  type SessionState,
  type SfxCue,
  type StageConfig,
  type StageEvent,
  type StageEventType,
  truncateDisplay,
} from '@miu/shared';
import { vi } from '@miu/shared/i18n/vi';
import { catName } from './cats';

/** Live events kept for the debug panel (a dev aid, not a game rule). */
const MAX_DEBUG_EVENTS = 30;

/** A multiple-choice option; `correct` is known once the answer window has closed. */
export interface ChoiceView {
  letter: ChoiceLetter;
  text: string;
}

/** A team's level-up line on the summary; null on a row whose cat did not level up. */

export interface TeamRowView {
  cat: CatView;
  score: number;
  roundsWon: number;
}

export interface PlayerRowView {
  userId: string;
  /** Cut to the configured length. */
  nickname: string;
  /** The team the player scored for. */
  cat: CatView;
  points: number;
}

/** The ring countdown in the top-right corner of the question. */
export interface CountdownView {
  secondsLeft: number;
  /** Share of the answer window still left, 1 when it opens and 0 when it closes. */
  fraction: number;
  /** The last seconds: the ring pulses. */
  urgent: boolean;
}

/** Large is 56px, small 44px; either way the question stays within three lines. */
export type PromptSize = 'large' | 'small';

/** One cat's line on the head keeper page: "Miu Cam · Lan · 23 câu đúng", or "Miu Cam · chưa có". */
export interface HeadKeeperLineView {
  cat: CatView;
  /** The head keeper, nickname cut; null when nobody answered correctly for the cat this week. */
  keeper: { nickname: string; correctAnswers: number } | null;
}

/** What the content zone shows. */
export type ContentZone =
  /** Joining instructions; each cat's number is its cat id. */
  | { mode: 'joining'; lobby: boolean; cats: CatView[] }
  | {
      mode: 'question';
      roundId: string;
      prompt: string;
      promptSize: PromptSize;
      /** Null for a fill-in question. */
      choices: ChoiceView[] | null;
      /** Guesses per team member on a fill-in question; null for multiple choice. */
      guessLimit: number | null;
      countdown: CountdownView;
    }
  | {
      mode: 'result';
      roundId: string;
      prompt: string;
      promptSize: PromptSize;
      choices: (ChoiceView & { correct: boolean })[] | null;
      /** The correct letter, or the answer of a fill-in question. */
      answer: string;
      /** The round winner; null when no team won. */
      winner: CatView | null;
      /** Nicknames of the first correct answers, fastest first. */
      fastest: string[];
      /** Correct players not named in `fastest`. */
      moreCorrect: number;
    }
  | { mode: 'leaderboard'; teams: TeamRowView[]; players: PlayerRowView[] }
  | {
      mode: 'summary';
      /** Empty when no team scored; several when the win is shared. */
      winners: CatView[];
      teams: (TeamRowView & {
        expGained: number;
        /** The level-up line, or null when the cat did not level up. */
        levelUp: string | null;
      })[];
      players: PlayerRowView[];
    }
  /** "Sen chính tuần này": the second page of the waiting screen and the summary, one line per cat. */
  | { mode: 'headKeepers'; lines: HeadKeeperLineView[] }
  /** The host paused: the pause message replaces whatever the session was showing. */
  | { mode: 'paused' }
  /** A state whose data has not arrived yet; nothing is drawn. */
  | { mode: 'blank' };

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
  /** The room-event effect playing behind the panels and cat tiles; null when none. */
  roomEffect: RoomEffectView | null;
  /** What the stage's audio player should be doing; SFX cues come from `takeCues`. */
  audio: AudioSettings;
  /** For the debug panel. */
  debug: {
    /** Newest first. */
    events: LiveEvent[];
    bridge: BridgeView | undefined;
    viewers: number;
  };
}

/** A room event's background effect, playing from `startedAt` until `endsAt` (epoch ms). */
export interface RoomEffectView {
  /** The room event's id: a new id is a new effect, started over. */
  id: number;
  kind: RoomEffect;
  startedAt: number;
  endsAt: number;
  /** URLs of the pictures the effect draws (served by core); empty for an effect of drawn shapes. */
  pictures: string[];
}

/** Until the stage has heard from core, no music. */
const NOT_CONNECTED_AUDIO: AudioSettings = { musicOn: false, masterVolume: 1 };

/** What a toast is about (a join, a follow, a core toast's own kind…); drives its look. */
export type ToastSource =
  | 'join'
  | 'switch'
  | 'follow'
  | 'gift'
  | 'roomEvent'
  | 'info'
  | 'score'
  | 'reminder'
  | 'levelUp';

/** The kinds of gift thank-you line, each rotating through its own templates. */
type GiftLine = keyof Pick<typeof vi.gift, 'food' | 'toy' | 'grooming' | 'roomEvent' | 'noTeam'>;

/**
 * Toasts that may be dropped while waiting, so a burst of gifts or follows
 * cannot delay the strip for long: the thank-you lines. Level-ups, team joins,
 * score replies and reminders always show.
 */
const DROPPABLE_TOASTS: ReadonlySet<ToastSource> = new Set(['gift', 'roomEvent', 'follow']);

export interface ToastView {
  id: number;
  kind: ToastSource;
  text: string;
}

/** A toast with the time it is shown, which may be later than it arrived while the strip is full. */
interface ScheduledToast extends ToastView {
  /** Epoch ms when the toast appears. */
  shownAt: number;
}

/** The cat tile's border, from the outfit the cat wears. */
export type TileBorder = { kind: 'solid'; color: string } | { kind: 'gradient'; colors: string[] };

export interface CatTileView {
  cat: CatView;
  members: number;
  play: CatPlayState;
  /**
   * URL of the clip the tile plays, from the cat manifest: the level-up clip
   * while it plays, otherwise the clip for the cat's outfit and play state
   * (the default outfit's clip for a state the outfit has none for).
   */
  clip: string;
  border: TileBorder;
  /** The cat's level-up clip is playing (once, not looped). */
  levelUp: boolean;
  /** How far the cat is from its level's start (0) to its next level (1). */
  levelProgress: number;
  /** Team members who have answered, while the round's answer window is open; null otherwise. */
  answered: number | null;
  /** The team's round score once the round result is in (reveal, celebrate); null otherwise. */
  roundScore: number | null;
  /** The item picture shown in the clip's corner while a care action plays; null otherwise. */
  prop: PropView | null;
}

/** The picture of the item a cat's care action is for. */
export interface PropView {
  itemId: string;
  /** Served by core (and proxied by the dev stage). */
  url: string;
}

/** Play states that show the item of their care action: the care clips; a room event's dance shows none. */
const PROP_STATES: ReadonlySet<CatPlayState> = new Set(CARE_CLIP_STATES);

/** What the presenter remembers between events. Treat as opaque outside this module. */
export interface PresenterState {
  snapshot: GameSnapshot | undefined;
  toasts: ScheduledToast[];
  nextToastId: number;
  debugEvents: LiveEvent[];
  /** The answer window of the round on screen, as first seen; a resume keeps it. */
  countdown: { roundId: string; totalMs: number } | undefined;
  /** SFX cues set off by events, waiting for `takeCues`. */
  pendingCues: SfxCue[];
  /** Type of the last event received; null before the first. */
  lastEventType: StageEventType | null;
  /** When `takeCues` last ran; null before its first call. */
  cuedUntil: number | null;
  /**
   * The latest batch of level-ups: these cats play their level-up clip together
   * from `startedAt`, each in the outfit it wore when its level-up arrived.
   */
  levelUps: { catIds: CatId[]; startedAt: number; outfitsBefore: Partial<Record<CatId, string>> } | null;
  /** Gift thank-you lines shown so far per kind; picks each kind's next template. */
  giftLines: Record<GiftLine, number>;
  /** The session state on screen and when the stage saw it begin; its pages count from then. */
  stateSince: { state: SessionState; at: number } | null;
  /** The id of the last room event whose cue played; a room event cut short and started again stays silent. */
  cuedRoomEvent: number | null;
}

/**
 * The stage's decision logic as pure functions: `receive` folds a StageEvent
 * into the state, `present` turns the state and the current time into what the
 * overlay draws. It owns no timers; the caller passes the time in.
 */
export function createStagePresenter(
  stageConfig: Pick<StageConfig, 'toasts' | 'content' | 'catClips'>,
  audioConfig: Pick<AudioConfig, 'countdownTickSeconds'>,
  /** The item catalog (`config/items.json`): the buffet effect draws its food pictures. */
  items: readonly Item[],
) {
  const { toasts: toastConfig, content: contentConfig } = stageConfig;
  const toastMs = toastConfig.seconds * 1000;
  const levelUpMs = stageConfig.catClips.levelUpClipSeconds * 1000;
  const pageMs = contentConfig.pageSeconds * 1000;
  /** Cuts a nickname so one long name cannot break the layout. */
  const cut = (nickname: string) => truncateDisplay(nickname, contentConfig.nicknameMaxChars);
  const effectPictures: Record<RoomEffect, string[]> = {
    fishRain: ROOM_EFFECT_PICTURES.fishRain.map(effectPictureUrl),
    // Confetti with the food the cats eat, rising.
    buffet: [
      ...ROOM_EFFECT_PICTURES.buffet.map(effectPictureUrl),
      ...items.filter((item) => item.category === 'food').map((item) => `/${itemPicturePath(item.id)}`),
    ],
    disco: ROOM_EFFECT_PICTURES.disco.map(effectPictureUrl),
  };
  const initial: PresenterState = {
    snapshot: undefined,
    toasts: [],
    nextToastId: 1,
    debugEvents: [],
    countdown: undefined,
    pendingCues: [],
    lastEventType: null,
    cuedUntil: null,
    levelUps: null,
    giftLines: { food: 0, toy: 0, grooming: 0, roomEvent: 0, noTeam: 0 },
    stateSince: null,
    cuedRoomEvent: null,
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
    const joinsBatch = event.type === 'cat.levelup' && joinsLevelUpBatch(state, now);
    const pendingCues = [...state.pendingCues, ...cuesFor(event, state, joinsBatch)];
    const gift = event.type === 'gift.received' ? giftToast(event, snapshot, state.giftLines, cut) : undefined;
    const next = {
      ...state,
      snapshot,
      debugEvents,
      pendingCues,
      cuedRoomEvent: cuedRoomEventAfter(state.cuedRoomEvent, event),
      lastEventType: event.type,
      countdown: countdownFor(state.countdown, snapshot, now),
      levelUps: levelUpsAfter(state, event, joinsBatch, now),
      giftLines: gift ? { ...state.giftLines, [gift.line]: state.giftLines[gift.line] + 1 } : state.giftLines,
      stateSince: stateSinceAfter(state.stateSince, snapshot, now),
    };
    const toast = gift?.toast ?? toastFor(event, snapshot, cut);
    if (!toast) return next;
    return {
      ...next,
      toasts: enqueueToast(state.toasts, { ...toast, id: state.nextToastId }, now),
      nextToastId: state.nextToastId + 1,
    };
  }

  /**
   * Adds a toast to the strip. Toasts are shown in arrival order, each for the
   * same time, so a waiting one takes the slot of the toast `maxVisible` places
   * before it once that ends. At most `maxQueued` wait: past that, the oldest
   * waiting droppable toast (the new one included) is dropped, and the ones
   * behind it move up. A queue of toasts that are never dropped still grows.
   */
  function enqueueToast(scheduled: ScheduledToast[], toast: ToastView, now: number): ScheduledToast[] {
    const live = scheduled.filter((t) => t.shownAt + toastMs > now);
    const shown = live.filter((t) => t.shownAt <= now);
    const waiting: ToastView[] = [...live.filter((t) => t.shownAt > now), toast];
    const freeSlots = Math.max(0, toastConfig.maxVisible - shown.length);
    if (waiting.length - freeSlots > toastConfig.maxQueued) {
      const oldest = waiting.findIndex((t) => DROPPABLE_TOASTS.has(t.kind));
      if (oldest !== -1) waiting.splice(oldest, 1);
    }
    return waiting.reduce<ScheduledToast[]>((strip, t) => {
      const blocking = strip[strip.length - toastConfig.maxVisible];
      const shownAt = blocking ? Math.max(now, blocking.shownAt + toastMs) : now;
      return [...strip, { ...toView(t), shownAt }];
    }, shown);
  }

  function present(state: PresenterState, now: number): StageView {
    const { snapshot } = state;
    return {
      header: {
        roundNumber: snapshot?.session.roundNumber || null,
      },
      contentZone: snapshot ? contentZone(snapshot, state, now) : { mode: 'blank' },
      catTiles: snapshot ? catTiles(snapshot, levelUpPlaying(state, now)) : [],
      roomEffect: roomEffect(snapshot, now),
      toasts: {
        visible: state.toasts.filter((t) => t.shownAt <= now && now < t.shownAt + toastMs).map(toView),
        queued: state.toasts.filter((t) => t.shownAt > now).map(toView),
      },
      // Music plays once the stage is connected to core and while the host has it on.
      audio: snapshot?.audio ?? NOT_CONNECTED_AUDIO,
      debug: {
        events: state.debugEvents,
        bridge: snapshot?.bridge,
        viewers: snapshot?.viewers ?? 0,
      },
    };
  }

  function contentZone(snapshot: GameSnapshot, presenterState: PresenterState, now: number): ContentZone {
    const { state, paused } = snapshot.session;
    if (paused) return { mode: 'paused' };
    const { countdown, stateSince } = presenterState;
    if (hasHeadKeeperPage(state) && onSecondPage(stateSince, now)) {
      return headKeeperPage(snapshot);
    }
    const cat = (catId: CatId) => snapshot.cats.find((c) => c.id === catId);
    const playerRow = (p: PlayerResultView): PlayerRowView[] => {
      const c = cat(p.catId);
      return c ? [{ userId: p.userId, nickname: cut(p.nickname), cat: c, points: p.points }] : [];
    };
    switch (state) {
      case 'idle':
      case 'lobby':
        return { mode: 'joining', lobby: state === 'lobby', cats: snapshot.cats };
      case 'answering':
      case 'reveal':
      case 'celebrate': {
        const { round } = snapshot;
        if (!round) return { mode: 'blank' };
        const { result } = round;
        const question = {
          roundId: round.roundId,
          prompt: round.prompt,
          promptSize: promptSize(round.prompt),
        };
        // Until round.closed arrives the round is still shown as a question.
        if (!result) {
          return {
            mode: 'question',
            ...question,
            choices: choices(round),
            guessLimit: round.guessLimit,
            countdown: countdownView(round, countdown, now),
          };
        }
        const names = result.correctPlayers.map((p) => cut(p.nickname));
        return {
          mode: 'result',
          ...question,
          choices: choices(round)?.map((c) => ({ ...c, correct: c.letter === result.answer })) ?? null,
          answer: result.answer,
          winner: (result.winnerCatId !== null && cat(result.winnerCatId)) || null,
          fastest: names.slice(0, contentConfig.fastestPlayers),
          moreCorrect: Math.max(0, names.length - contentConfig.fastestPlayers),
        };
      }
      case 'intermission': {
        const { teams, players } = snapshot.leaderboard;
        return {
          mode: 'leaderboard',
          teams: teams.flatMap((t) => {
            const c = cat(t.catId);
            return c ? [{ cat: c, score: t.sessionScore, roundsWon: t.roundsWon }] : [];
          }),
          players: players.slice(0, contentConfig.leaderboardPlayers).flatMap(playerRow),
        };
      }
      case 'summary': {
        const result = snapshot.sessionResult;
        if (!result) return { mode: 'blank' };
        return {
          mode: 'summary',
          winners: result.winnerCatIds.flatMap((id) => cat(id) ?? []),
          teams: result.teams.flatMap((t) => {
            const c = cat(t.catId);
            if (!c) return [];
            const levelUp = result.levelUps.find((l) => l.catId === t.catId);
            return [
              {
                cat: c,
                score: t.sessionScore,
                roundsWon: t.roundsWon,
                expGained: result.catExpGained[t.catId],
                levelUp: levelUp ? vi.summary.levelUp(levelUp.level, levelUp.outfitId !== null) : null,
              },
            ];
          }),
          players: result.players.slice(0, contentConfig.summaryPlayers).flatMap(playerRow),
        };
      }
    }
  }

  /** The effect of the room event the cats dance to, until its end. */
  function roomEffect(snapshot: GameSnapshot | undefined, now: number): RoomEffectView | null {
    const roomEvent = snapshot?.roomEvent;
    if (!roomEvent || now >= roomEvent.endsAt) return null;
    const { id, effect, startedAt, endsAt } = roomEvent;
    return { id, kind: effect, startedAt, endsAt, pictures: effectPictures[effect] };
  }

  /** Pages alternate every `pageSeconds` from when the state began, starting on the state's own page. */
  function onSecondPage(stateSince: PresenterState['stateSince'], now: number): boolean {
    if (!stateSince) return false;
    return Math.floor(Math.max(0, now - stateSince.at) / pageMs) % 2 === 1;
  }

  function headKeeperPage(snapshot: GameSnapshot): ContentZone {
    return {
      mode: 'headKeepers',
      lines: snapshot.cats.map((cat) => {
        const keeper = snapshot.headKeepers[cat.id];
        return {
          cat,
          keeper: keeper && { nickname: cut(keeper.nickname), correctAnswers: keeper.correctAnswers },
        };
      }),
    };
  }

  function promptSize(prompt: string): PromptSize {
    return displayLength(prompt) <= contentConfig.largePromptMaxChars ? 'large' : 'small';
  }

  function countdownView(
    round: RoundView,
    countdown: PresenterState['countdown'],
    now: number,
  ): CountdownView {
    const leftMs = Math.max(0, round.endsAt - now);
    const totalMs = countdown?.roundId === round.roundId ? countdown.totalMs : leftMs;
    const secondsLeft = Math.ceil(leftMs / 1000);
    return {
      secondsLeft,
      fraction: totalMs > 0 ? Math.min(1, leftMs / totalMs) : 0,
      urgent: secondsLeft <= contentConfig.urgentSeconds,
    };
  }

  /**
   * Core sends every level-up of an ended session back to back: they form one
   * batch whose clips all start with the first, so the cats play together, with
   * one SFX cue. A level-up right after another while that batch's clips still
   * play joins it; any other level-up starts a new batch.
   */
  function joinsLevelUpBatch(state: PresenterState, now: number): boolean {
    const batch = state.levelUps;
    return state.lastEventType === 'cat.levelup' && batch !== null && now < batch.startedAt + levelUpMs;
  }

  /**
   * The cats whose level-up clip plays at `now`, each with the outfit it wore
   * before: a newly unlocked outfit shows only once the clip has played.
   */
  function levelUpPlaying({ levelUps }: PresenterState, now: number): LevelingUp {
    const playing = levelUps && levelUps.startedAt <= now && now < levelUps.startedAt + levelUpMs;
    if (!playing) return new Map();
    return new Map(levelUps.catIds.map((id) => [id, levelUps.outfitsBefore[id]]));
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

function effectPictureUrl(name: EffectPicture): string {
  return `/${effectPicturePath(name)}`;
}

/** The level-up batch after an event; `joinsBatch` says whether a level-up joins the current batch. */
function levelUpsAfter(
  state: PresenterState,
  event: StageEvent,
  joinsBatch: boolean,
  now: number,
): PresenterState['levelUps'] {
  if (event.type !== 'cat.levelup') return state.levelUps;
  const outfitBefore = state.snapshot?.cats.find((c) => c.id === event.catId)?.outfitId;
  const outfit = outfitBefore === undefined ? {} : { [event.catId]: outfitBefore };
  const batch = state.levelUps;
  if (joinsBatch && batch) {
    return {
      ...batch,
      catIds: [...batch.catIds, event.catId],
      outfitsBefore: { ...batch.outfitsBefore, ...outfit },
    };
  }
  return { catIds: [event.catId], startedAt: now, outfitsBefore: outfit };
}

/** Cats playing their level-up clip, each with the outfit it wore before the level-up (if known). */
type LevelingUp = ReadonlyMap<CatId, string | undefined>;

/**
 * The SFX cues an event sets off, judged against the state before it;
 * `joinsBatch` says whether a level-up joins the current level-up batch.
 */
function cuesFor(event: StageEvent, state: PresenterState, joinsBatch: boolean): SfxCue[] {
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
      // One cue per level-up batch.
      return joinsBatch ? [] : ['levelUp'];
    case 'roomEvent.started':
      // One cue per room event, as its effect starts: not again when a dance cut short starts over.
      return event.roomEvent.id === state.cuedRoomEvent ? [] : ['roomEvent'];
    default:
      return [];
  }
}

/**
 * The room event whose cue has played: the one starting, or for a snapshot the
 * one already dancing (its effect shows without a sound).
 */
function cuedRoomEventAfter(current: number | null, event: StageEvent): number | null {
  if (event.type === 'roomEvent.started') return event.roomEvent.id;
  if (event.type === 'state.snapshot') return event.snapshot.roomEvent?.id ?? current;
  return current;
}

/** Starts the page count over whenever the session state on screen changes. */
function stateSinceAfter(
  current: PresenterState['stateSince'],
  snapshot: GameSnapshot | undefined,
  now: number,
): PresenterState['stateSince'] {
  if (!snapshot) return current;
  const { state } = snapshot.session;
  return current?.state === state ? current : { state, at: now };
}

/** Remembers a round's answer window the first time it is seen, so a resume keeps the ring's scale. */
function countdownFor(
  current: PresenterState['countdown'],
  snapshot: GameSnapshot | undefined,
  now: number,
): PresenterState['countdown'] {
  const round = snapshot?.round;
  if (!round || round.result) return current;
  if (current?.roundId === round.roundId) return current;
  return { roundId: round.roundId, totalMs: Math.max(0, round.endsAt - now) };
}

function choices(round: RoundView): ChoiceView[] | null {
  return (
    round.choices?.map((text, i) => ({ letter: CHOICE_LETTERS[i] ?? CHOICE_LETTERS[0], text })) ?? null
  );
}

function catTiles(snapshot: GameSnapshot, levelingUp: LevelingUp): CatTileView[] {
  const { round } = snapshot;
  return snapshot.cats.map((current) => {
    // Core shows the cats idle while the host pauses, care actions aside; no level-up clip plays then.
    const play = snapshot.catPlay[current.id];
    const levelUp = !snapshot.session.paused && levelingUp.has(current.id);
    // The level-up clip plays in the outfit the cat wore; a newly unlocked one shows after it.
    const cat = levelUp ? { ...current, outfitId: levelingUp.get(current.id) ?? current.outfitId } : current;
    return {
      cat,
      members: snapshot.teams.find((t) => t.catId === cat.id)?.members ?? 0,
      play,
      clip: levelUp ? clipUrl(levelUpClipPath(cat.id)) : clipFor(cat, play),
      border: tileBorder(cat),
      levelUp,
      levelProgress: levelProgress(cat),
      // Until round.closed arrives the round is still in its answer window, as in the content zone.
      answered: round && !round.result ? round.answeredByTeam[cat.id] : null,
      roundScore: round?.result ? round.result.teamScores[cat.id] : null,
      prop: levelUp ? null : propFor(play, snapshot.catItems[cat.id]),
    };
  });
}

/** The prop a care action shows: its item's picture, while the cat plays a care clip. */
function propFor(play: CatPlayState, itemId: string | null): PropView | null {
  if (itemId === null || !PROP_STATES.has(play)) return null;
  return { itemId, url: `/${itemPicturePath(itemId)}` };
}

function levelProgress({ exp, levelStartExp, nextLevelExp }: CatView): number {
  const span = nextLevelExp - levelStartExp;
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, (exp - levelStartExp) / span));
}

/**
 * The cat's clip for a play state: its outfit's clip, else the default
 * outfit's clip for that state, else its outfit's idle clip.
 */
function clipFor(cat: CatView, play: CatPlayState): string {
  const worn = cat.outfits.find((o) => o.id === cat.outfitId);
  const fallback = cat.outfits.find((o) => o.id === DEFAULT_OUTFIT_ID);
  if (worn?.states.includes(play)) return clipUrl(catClipPath(cat.id, worn.id, play));
  if (fallback?.states.includes(play)) return clipUrl(catClipPath(cat.id, fallback.id, play));
  return clipUrl(catClipPath(cat.id, cat.outfitId, 'idle'));
}

/** The worn outfit's border; the team colour for an outfit the cat's manifest does not list. */
function tileBorder(cat: CatView): TileBorder {
  const border = cat.outfits.find((o) => o.id === cat.outfitId)?.border ?? cat.color;
  return typeof border === 'string' ? { kind: 'solid', color: border } : { kind: 'gradient', colors: [...border] };
}

/**
 * The thank-you toast for a finished gift streak: the next line of its kind
 * (the item's category, or `noTeam` for a giver without a team), and which
 * kind it used so the rotation moves on.
 */
function giftToast(
  event: Extract<StageEvent, { type: 'gift.received' }>,
  snapshot: GameSnapshot | undefined,
  shown: Record<GiftLine, number>,
  cut: (nickname: string) => string,
): { toast: { kind: ToastSource; text: string }; line: GiftLine } {
  const nickname = cut(event.nickname);
  const next = <T>(lines: readonly T[], line: GiftLine): T => lines[shown[line] % lines.length] as T;
  const { item, catId } = event;
  if (!item || catId === null) {
    const thanks = next(vi.gift.noTeam, 'noTeam')(nickname);
    return { toast: { kind: 'gift', text: vi.gift.withJoinReminder(thanks) }, line: 'noTeam' };
  }
  if (isRoomEvent(item)) {
    const text = next(vi.gift.roomEvent, 'roomEvent')(item.name, nickname);
    return { toast: { kind: 'roomEvent', text }, line: 'roomEvent' };
  }
  const cat = catName(snapshot?.cats ?? [], catId);
  const text = next(vi.gift[item.category], item.category)(cat, item.name, nickname);
  return { toast: { kind: 'gift', text }, line: item.category };
}

function toView({ id, kind, text }: ToastView): ToastView {
  return { id, kind, text };
}

/** The toast an event shows, if any. Cat names come from the snapshot after the event. */
function toastFor(
  event: StageEvent,
  snapshot: GameSnapshot | undefined,
  cut: (nickname: string) => string,
): { kind: ToastSource; text: string } | undefined {
  const name = (catId: CatView['id']) => catName(snapshot?.cats ?? [], catId);
  switch (event.type) {
    case 'team.joined':
      return event.switched
        ? { kind: 'switch', text: vi.toast.switched(cut(event.nickname), name(event.catId)) }
        : { kind: 'join', text: vi.toast.joined(cut(event.nickname), name(event.catId)) };
    case 'viewer.followed':
      return { kind: 'follow', text: vi.toast.follow(cut(event.nickname)) };
    case 'toast':
      return { kind: event.kind, text: event.text };
    case 'player.score':
      return {
        kind: 'score',
        text: vi.scoreCard(cut(event.nickname), name(event.catId), event.points, event.rank),
      };
    case 'team.reminder':
      return { kind: 'reminder', text: vi.teamReminder(event.nicknames.map(cut), event.others) };
    case 'cat.levelup':
      return {
        kind: 'levelUp',
        text: vi.toast.levelUp(name(event.catId), event.level, event.outfitId !== null),
      };
    default:
      return undefined;
  }
}

export type StagePresenter = ReturnType<typeof createStagePresenter>;
