import {
  DEFAULT_OUTFIT_ID,
  CAT_IDS,
  byTeam,
  type AdminWarning,
  type AdminWarningKind,
  type AudioSettings,
  type BridgeMode,
  type BridgeView,
  type CatId,
  type CatPlayState,
  type CatView,
  type GameSnapshot,
  type GiftCatalog,
  type GiftEvent,
  type HeadKeeperView,
  isRoomEvent,
  type HostCommand,
  type LeaderboardView,
  type PlayerResultView,
  type LiveEvent,
  type RoundResultView,
  type RoomEventView,
  type RoundView,
  type SessionResultView,
  type SessionState,
  type SessionView,
  type StageEvent,
  type TeamView,
  type UnfinishedSessionView,
} from '@miu/shared';
import { createActor, type Actor } from 'xstate';
import { vi } from '@miu/shared/i18n/vi';
import type { Clock } from '../clock.js';
import type { Random } from '../random.js';
import type { CatConfig, GameConfig } from '../config.js';
import type { Sanitize } from '../moderation.js';
import type { Question, QuestionSource } from '../questions/index.js';
import type {
  AnswerRecord,
  CatProgress,
  CompletedRound,
  GameStore,
  SessionCheckpoint,
} from '../store/index.js';
import { activeTeamMembers } from './activity.js';
import { CareActions } from './care-actions.js';
import { resolveGift } from './gifts.js';
import { isFillInGuess, isScoreCommand, judgeFillIn, parseChoiceAnswer } from './answers.js';
import { TOP_PLAYERS_LIMIT, rankInTeam, rankTeams, topPlayers } from './leaderboard.js';
import { headKeepers } from './head-keepers.js';
import { levelForExp, levelStartExp, outfitForLevel, weekStart } from './progression.js';
import { planRecovery, type RecoveryChoice } from './recovery.js';
import { TeamReminders } from './reminders.js';
import { comebackTeams, pointsForCorrectAnswer, roundScores } from './scoring.js';
import {
  saveEndedSession,
  sessionProgress,
  type SessionRecord,
  type Sighting,
} from './session-persistence.js';
import {
  addRoundToTotals,
  copySessionTotals,
  emptySessionTotals,
  type SessionTotals,
} from './session-totals.js';
import {
  createSessionMachine,
  describeSession,
  isAcceptingAnswers,
  type SessionMachineEvent,
} from './session-machine.js';
import { countMembers, joinTeam, parseTeamCommand, type Membership } from './teams.js';
import { roundWinner, sessionWinners } from './winners.js';

export interface GameEngineDeps {
  game: GameConfig;
  cats: CatConfig[];
  /** Items and gift rules: what a finished gift streak becomes. */
  gifts: GiftCatalog;
  bridgeMode: BridgeMode;
  /** The music switch and master volume until the host changes them (from the audio config). */
  audio: AudioSettings;
  sanitize: Sanitize;
  emit: (event: StageEvent) => void;
  /** Time and timers for the round phases; `systemClock` in production. */
  clock: Clock;
  /** Supplies the question for each new round. */
  questions: QuestionSource;
  /** Persistence for sessions, rounds and progression. */
  store: GameStore;
  /** Random source for the intermission length within its configured range. */
  random: Random;
}

interface Answer {
  userId: string;
  nickname: string;
  /** Team at the moment of answering; later switches don't move the points. */
  catId: CatId;
  correct: boolean;
  points: number;
}

interface OpenRound {
  id: string;
  number: number;
  question: Question;
  openedAt: number;
  endsAt: number;
  /** Set when the answer window closes. */
  closedAt: number | null;
  /** Every answer and fill-in guess that counted, in arrival order, as stored at End. */
  attempts: AnswerRecord[];
  /**
   * The answer that counts per player, in the order core received it: the
   * first letter on a multiple-choice question, the latest guess on a fill-in
   * question (so a correct guess sits where it arrived).
   */
  answers: Map<string, Answer>;
  /** Fill-in guesses used per player. */
  guesses: Map<string, number>;
  /** Correct answers so far; the next correct answer's speed-bonus rank. */
  correctCount: number;
  /** Set when the answer window closes. */
  result: RoundResultView | null;
  /** The session totals from before this round's result was added; End restores them. */
  totalsBeforeRound: SessionTotals | null;
}

export type HostCommandResult = { ok: true } | { ok: false; error: string };

/** The host commands the engine handles; the server restarts the bridge itself. */
export type GameCommand = Exclude<HostCommand, { type: 'restartBridge' }>;

type SessionCommand = Exclude<
  GameCommand,
  { type: 'resolveUnfinishedSession' | 'setMusic' | 'setMasterVolume' }
>;

function toMachineEvent(command: SessionCommand): SessionMachineEvent {
  switch (command.type) {
    case 'startSession':
      return { type: 'START' };
    case 'nextRound':
      return { type: 'NEXT_ROUND' };
    case 'setAutoAdvance':
      return { type: 'SET_AUTO_ADVANCE', enabled: command.enabled };
    case 'pause':
      return { type: 'PAUSE' };
    case 'resume':
      return { type: 'RESUME' };
    case 'endSession':
      return { type: 'END' };
  }
}

/**
 * What a finished session leaves behind, built on entering `summary` from
 * completed rounds only (an unfinished round is discarded first).
 */
interface SessionOutcome {
  sessionScores: Record<CatId, number>;
  roundsWon: Record<CatId, number>;
  winnerCatIds: CatId[];
  /** Session points of every player who scored, in the order they first scored. */
  players: PlayerResultView[];
  /** Rounds played to the end. */
  rounds: number;
}

/**
 * Single source of truth for the game. Receives normalized live events and
 * host commands, owns the session machine, and emits stage events.
 */
export class GameEngine {
  private readonly memberships = new Map<string, Membership>();
  private viewers = 0;
  private bridge: BridgeView;
  private readonly session: Actor<ReturnType<typeof createSessionMachine>>;
  private sessionState: SessionState = 'idle';
  private paused = false;
  private autoAdvance: boolean;
  private roundNumber = 0;
  /** Database id of the running session; null before Start. */
  private sessionId: number | null = null;
  private sessionStartedAt = 0;
  /** Rounds of this session played through to intermission. */
  private completedRounds: CompletedRound[] = [];
  /** When each team member first joined a team this session. */
  private readonly joinedAt = new Map<string, number>();
  /** Team members seen this session, stored as players at End. */
  private readonly sightings = new Map<string, Sighting>();
  /** Every cat's lifetime EXP and level, as stored. */
  private catProgress: Record<CatId, CatProgress>;
  /**
   * The outfit each cat wears: the highest its level unlocks, so it follows cat
   * EXP and needs no storage. At End it switches only after the level-up.
   */
  private readonly wornOutfits: Record<CatId, string>;
  private round: OpenRound | null = null;
  /** When each player last made a chat comment that was not an answer. */
  private readonly lastCommentAt = new Map<string, number>();
  /** Session scores, rounds won and player points of the session's revealed rounds. */
  private totals: SessionTotals = emptySessionTotals();
  /** The leaderboard as last published at intermission. */
  private leaderboard: LeaderboardView = this.buildLeaderboard();
  /** The clip each cat shows: its care action while one plays, otherwise its game state. */
  private readonly catPlay: Record<CatId, CatPlayState> = byTeam((): CatPlayState => 'idle');
  /** The item of the care action each cat shows; null while it shows its game state. */
  private readonly catItems: Record<CatId, string | null> = byTeam((): string | null => null);
  /** The clip the game itself wants each cat in (idle, or dance and sad at celebrate and summary). */
  private readonly gameState: Record<CatId, CatPlayState> = byTeam((): CatPlayState => 'idle');
  private readonly care: CareActions;
  private reminders = new TeamReminders();
  /** Set on entering `summary`, cleared when the session returns to idle. */
  private sessionResult: SessionResultView | null = null;
  /** When each player last got a `!diem` card, for the per-player cooldown. */
  private readonly lastScoreCardAt = new Map<string, number>();
  /** Open host warnings by kind, in the order they were raised. */
  private readonly warnings = new Map<AdminWarningKind, AdminWarning>();
  /** A session found unfinished on startup, waiting for the host to resume or end it. */
  private unfinished: SessionCheckpoint | null;
  /** Rounds lost in a crash of the session being ended after a restart; End marks them discarded. */
  private lostRounds: number[] = [];
  /** The host's music switch and master volume; kept in memory only. */
  private audio: AudioSettings;
  /** The room event the four cats are dancing to; null otherwise. */
  private roomEvent: RoomEventView | null = null;
  /** Room events shown since core started; picks the next one in rotation. */
  private roomEventTurn = 0;
  /** Stages whose browser currently blocks their audio. */
  private readonly blockedStages = new Set<string>();
  /** Each cat's head keeper this week, as of the last time the session entered idle, lobby or summary. */
  private headKeepers: Record<CatId, HeadKeeperView | null>;

  constructor(private readonly deps: GameEngineDeps) {
    this.bridge = { mode: deps.bridgeMode, status: 'disconnected' };
    this.audio = { ...deps.audio };
    this.care = new CareActions({
      clock: deps.clock,
      maxQueued: deps.game.care.maxQueuedActions,
      actionMs: deps.game.care.actionSeconds * 1000,
      changed: (catId) => this.showCat(catId),
      roomEventStarted: ({ id, itemId }) => {
        const item = deps.gifts.items.find((i) => i.id === itemId);
        // Only room-event items are ever queued as room events.
        if (!item || !isRoomEvent(item)) return;
        const startedAt = deps.clock.now();
        const endsAt = startedAt + deps.game.care.actionSeconds * 1000;
        this.roomEvent = { id, itemId, effect: item.effect, startedAt, endsAt };
        deps.emit({ type: 'roomEvent.started', roomEvent: this.roomEvent });
      },
      roomEventEnded: ({ id }) => {
        if (this.roomEvent?.id !== id) return;
        this.roomEvent = null;
        deps.emit({ type: 'roomEvent.ended', id });
      },
    });
    const stored = new Map(deps.store.loadCats(deps.cats).map((cat) => [cat.id, cat]));
    // Levels are recomputed from lifetime EXP, so a change of level curve never leaves a stale level.
    const progressOf = (id: CatId): CatProgress => {
      const exp = stored.get(id)?.exp ?? 0;
      return { id, exp, level: levelForExp(exp, deps.game.progression) };
    };
    this.catProgress = byTeam(progressOf);
    this.wornOutfits = byTeam((id) => this.unlockedOutfit(id));
    this.headKeepers = this.readHeadKeepers();
    const { round, session } = deps.game;
    this.autoAdvance = round.autoAdvance;
    const machine = createSessionMachine({
      answeringMs: round.answeringSeconds * 1000,
      revealMs: round.revealSeconds * 1000,
      celebrateMs: round.celebrateSeconds * 1000,
      intermissionMs: () => {
        const [min, max] = round.intermissionSeconds;
        return Math.round((min + deps.random() * Math.max(0, max - min)) * 1000);
      },
      summaryMs: session.summarySeconds * 1000,
      autoAdvance: round.autoAdvance,
      now: () => deps.clock.now(),
      openRound: () => this.openRound(),
      closeRound: () => this.closeRound(),
      hasRoundWinner: () => this.round?.result?.winnerCatId != null,
      celebrate: () => this.celebrate(),
      finishRound: () => this.finishRound(),
      resumed: (remainingMs) => this.resumed(remainingMs),
      endSession: () => this.endSession(),
      resetSession: () => this.resetSession(),
    });
    this.session = createActor(machine, { clock: deps.clock });
    this.session.subscribe((snapshot) => {
      const { state, paused, autoAdvance } = describeSession(snapshot);
      if (
        state === this.sessionState &&
        paused === this.paused &&
        autoAdvance === this.autoAdvance
      ) {
        return;
      }
      const pauseChanged = paused !== this.paused;
      const stateChanged = state !== this.sessionState;
      this.sessionState = state;
      this.paused = paused;
      this.autoAdvance = autoAdvance;
      this.deps.emit({ type: 'session.state', session: this.sessionView() });
      if (pauseChanged) for (const catId of CAT_IDS) this.showCat(catId);
      // The summary reads the ended session too: End has stored it by now.
      if (stateChanged && (state === 'idle' || state === 'lobby' || state === 'summary')) {
        this.headKeepers = this.readHeadKeepers();
        this.deps.emit({ type: 'headKeepers.updated', headKeepers: this.headKeepers });
      }
    });
    this.session.start();
    this.unfinished = deps.store.unfinishedSession() ?? null;
    if (this.unfinished) {
      this.deps.emit({ type: 'session.unfinished', unfinished: this.unfinishedView() });
    }
  }

  /** Applies a host command from the admin panel. */
  command(command: GameCommand): HostCommandResult {
    if (command.type === 'resolveUnfinishedSession') return this.resolveUnfinished(command.choice);
    // Audio settings are independent of the session and apply in every state.
    if (command.type === 'setMusic') return this.setAudio({ ...this.audio, musicOn: command.enabled });
    if (command.type === 'setMasterVolume') {
      return this.setAudio({ ...this.audio, masterVolume: command.volume });
    }
    if (command.type === 'startSession' && this.unfinished) {
      return { ok: false, error: 'resume or end the unfinished session first' };
    }
    const event = toMachineEvent(command);
    if (!this.session.getSnapshot().can(event)) {
      const state = this.paused ? `${this.sessionState} (paused)` : this.sessionState;
      return { ok: false, error: `${command.type} is not allowed in state ${state}` };
    }
    this.session.send(event);
    if (command.type === 'startSession') {
      this.sessionStartedAt = this.deps.clock.now();
      this.sessionId = this.deps.store.startSession(this.sessionStartedAt);
    }
    return { ok: true };
  }

  handle(raw: LiveEvent): void {
    const event = this.sanitizeEvent(raw);
    this.deps.emit({ type: 'debug.event', event });

    switch (event.type) {
      case 'chat': {
        const catId = parseTeamCommand(event.text);
        if (catId) {
          this.join(event.userId, event.nickname, catId);
          this.lastCommentAt.set(event.userId, this.deps.clock.now());
          break;
        }
        // Parse the raw text: masking must never change what counts as a command or an answer.
        if (raw.type === 'chat' && isScoreCommand(raw.text)) {
          this.showScoreCard(event.userId, event.nickname);
          this.lastCommentAt.set(event.userId, this.deps.clock.now());
          break;
        }
        if (raw.type === 'chat' && this.answer(event.userId, event.nickname, raw.text)) break;
        this.lastCommentAt.set(event.userId, this.deps.clock.now());
        break;
      }
      case 'follow':
        this.deps.emit({ type: 'viewer.followed', userId: event.userId, nickname: event.nickname });
        break;
      case 'viewers':
        this.viewers = event.count;
        this.deps.emit({ type: 'viewers.updated', count: event.count });
        break;
      case 'connection':
        // Never ends a session: only the host does that.
        // Rebuilt from the event, so an old attempt number never outlives a reconnect.
        this.bridge = {
          mode: this.bridge.mode,
          status: event.status,
          ...(event.detail !== undefined && { detail: event.detail }),
          ...(event.attempt !== undefined && { attempt: event.attempt }),
          ...(event.maxAttempts !== undefined && { maxAttempts: event.maxAttempts }),
        };
        this.deps.emit({ type: 'bridge.status', bridge: this.bridge });
        break;
      case 'streamEnd':
        // The session keeps running; the host must press End to save EXP.
        if (this.sessionState !== 'idle' && this.sessionState !== 'summary') {
          this.raiseWarning({ kind: 'streamEnded', text: vi.adminWarning.streamEnded });
        }
        break;
      case 'gift':
        // A streak counts once, when it ends.
        if (event.streakEnded) this.receiveGift(event);
        break;
      case 'like':
      case 'roomJoin':
        // Likes as petting arrive in a later milestone; neither touches scores or EXP.
        break;
    }
    if (raw.type === 'chat') this.sawPlayer(raw.userId, raw.nickname);
  }

  /**
   * A finished gift streak, in any session state: it becomes an item for the
   * giver's cat (their team at this moment), is stored, and the overlay thanks
   * the giver. A viewer without a team is thanked and reminded to join, and no
   * cat gets an item. Gifts never touch points, scores or EXP.
   */
  private receiveGift(gift: GiftEvent): void {
    const catId = this.memberships.get(gift.userId)?.catId ?? null;
    const item = catId === null ? null : resolveGift(gift, this.deps.gifts, this.roomEventTurn);
    if (item && isRoomEvent(item)) this.roomEventTurn += 1;
    this.deps.store.recordGift({
      sessionId: this.sessionId,
      userId: gift.userId,
      giftName: gift.giftName,
      giftId: gift.giftId,
      repeatCount: gift.repeatCount,
      diamonds: gift.diamonds,
      catId,
      itemId: item?.id ?? null,
      createdAt: this.deps.clock.now(),
    });
    this.deps.emit({ type: 'gift.received', userId: gift.userId, nickname: gift.nickname, catId, item });
    if (catId === null || item === null) return;
    if (isRoomEvent(item)) this.care.addRoomEvent(item.id);
    else this.care.add(catId, item);
  }

  /**
   * Notes a team member's comment so End can store them as a player. Keeps
   * the raw nickname: the database is never shown to viewers, and the
   * banned-word list may change.
   */
  private sawPlayer(userId: string, nickname: string): void {
    if (!this.memberships.has(userId) || this.sessionState === 'summary') return;
    const now = this.deps.clock.now();
    const firstSeenAt = this.sightings.get(userId)?.firstSeenAt ?? now;
    this.sightings.set(userId, { nickname, firstSeenAt, lastSeenAt: now });
  }

  /**
   * A stage (one overlay connection, by an id the server gives it) reports whether
   * the browser lets it play audio. While any stage is blocked the host sees a
   * warning (admin shows it, the overlay never does).
   */
  stageAudio(stageId: string, status: 'blocked' | 'resumed'): void {
    if (status === 'blocked') {
      if (this.blockedStages.size === 0) {
        this.raiseWarning({ kind: 'audioBlocked', text: vi.adminWarning.audioBlocked });
      }
      this.blockedStages.add(stageId);
    } else {
      this.stageLeft(stageId);
    }
  }

  /** A stage disconnected (closed or reloaded); its audio block no longer counts. */
  stageLeft(stageId: string): void {
    if (!this.blockedStages.delete(stageId)) return;
    if (this.blockedStages.size === 0) this.clearWarning('audioBlocked');
  }

  snapshot(): GameSnapshot {
    return {
      cats: this.catViews(),
      teams: this.teams(),
      viewers: this.viewers,
      bridge: this.bridge,
      session: this.sessionView(),
      round: this.round ? this.roundView(this.round) : null,
      leaderboard: this.leaderboard,
      catPlay: { ...this.catPlay },
      catItems: { ...this.catItems },
      roomEvent: this.roomEvent,
      sessionResult: this.sessionResult,
      unfinishedSession: this.unfinishedView(),
      warnings: [...this.warnings.values()],
      audio: { ...this.audio },
      headKeepers: { ...this.headKeepers },
    };
  }

  /** Each cat's head keeper for the current week, from the stored correct answers; nicknames sanitized. */
  private readHeadKeepers(): Record<CatId, HeadKeeperView | null> {
    const now = this.deps.clock.now();
    const offset = this.deps.game.progression.weeklyResetUtcOffsetHours;
    const keepers = headKeepers(this.deps.store.correctAnswersSince(weekStart(now, offset)), now, offset);
    return byTeam((catId) => {
      const keeper = keepers[catId];
      return keeper && { ...keeper, nickname: this.deps.sanitize(keeper.nickname) };
    });
  }

  /**
   * The question players can answer right now, with its answer, and when the
   * answer window closes; null while answers are not accepted (including while
   * paused). Only for the mock bridge's viewer simulation: never sent to a
   * client, since the answer stays secret until reveal.
   */
  openQuestion(): { question: Question; endsAt: number } | null {
    const round = this.round;
    if (!isAcceptingAnswers(this.session.getSnapshot()) || !round || round.result) return null;
    return { question: round.question, endsAt: round.endsAt };
  }

  private unfinishedView(): UnfinishedSessionView | null {
    if (!this.unfinished) return null;
    const { sessionId, startedAt, rounds } = this.unfinished;
    return { sessionId, startedAt, rounds: rounds.length };
  }

  private setAudio(audio: AudioSettings): HostCommandResult {
    this.audio = audio;
    this.deps.emit({ type: 'audio.settings', audio: { ...audio } });
    return { ok: true };
  }

  private raiseWarning(warning: AdminWarning): void {
    // Re-raising moves the warning to the end, like a fresh one.
    this.warnings.delete(warning.kind);
    this.warnings.set(warning.kind, warning);
    this.deps.emit({ type: 'admin.warning', warning });
  }

  private clearWarning(kind: AdminWarningKind): void {
    if (!this.warnings.delete(kind)) return;
    this.deps.emit({ type: 'admin.warningCleared', kind });
  }

  /** The host's answer to the startup prompt; see `planRecovery`. */
  private resolveUnfinished(choice: RecoveryChoice): HostCommandResult {
    const checkpoint = this.unfinished;
    if (!checkpoint) return { ok: false, error: 'there is no unfinished session to resolve' };
    this.unfinished = null;
    this.deps.emit({ type: 'session.unfinished', unfinished: null });
    const plan = planRecovery(checkpoint, choice, this.deps.sanitize);
    this.deps.store.dropRounds(checkpoint.sessionId, plan.dropRounds);
    this.lostRounds = plan.lostRounds;

    const restored = plan.session;
    this.sessionId = restored.sessionId;
    this.sessionStartedAt = restored.startedAt;
    this.memberships.clear();
    for (const [userId, m] of restored.memberships) this.memberships.set(userId, m);
    this.joinedAt.clear();
    for (const [userId, at] of restored.joinedAt) this.joinedAt.set(userId, at);
    this.completedRounds = restored.completedRounds;
    this.roundNumber = restored.roundNumber;
    this.totals = restored.totals;
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
    this.publishLeaderboard();

    this.session.send({ type: 'RECOVER', into: plan.into });
    return { ok: true };
  }

  private sessionView(): SessionView {
    return {
      state: this.sessionState,
      roundNumber: this.roundNumber,
      autoAdvance: this.autoAdvance,
      paused: this.paused,
    };
  }

  private openRound(): void {
    if (this.sessionId === null) throw new Error('a round opened outside a session');
    const now = this.deps.clock.now();
    const pick = this.deps.questions.next();
    if (pick.reused) {
      const days = this.deps.game.questions.repeatWindowDays;
      this.raiseWarning({
        kind: 'questionBankExhausted',
        text: vi.adminWarning.questionBankExhausted(days),
      });
    }
    this.roundNumber += 1;
    this.deps.store.recordRound({
      sessionId: this.sessionId,
      number: this.roundNumber,
      questionId: pick.question.id,
      openedAt: now,
    });
    this.round = {
      id: `round-${this.roundNumber}`,
      number: this.roundNumber,
      question: pick.question,
      openedAt: now,
      endsAt: now + this.deps.game.round.answeringSeconds * 1000,
      closedAt: null,
      attempts: [],
      answers: new Map(),
      guesses: new Map(),
      correctCount: 0,
      result: null,
      totalsBeforeRound: null,
    };
    this.deps.emit({ type: 'round.opened', round: this.roundView(this.round) });
  }

  /**
   * Records a team member's answer while the answer window is open: the first
   * letter on a multiple-choice question; on a fill-in question, guesses up to
   * the configured limit until one is correct. An answer from a viewer without
   * a team earns nothing and only queues a reminder. Returns whether the comment
   * was taken as an answer attempt (and so is not chat for activity tracking).
   */
  private answer(userId: string, nickname: string, text: string): boolean {
    const round = this.round;
    if (!isAcceptingAnswers(this.session.getSnapshot()) || !round || round.result) return false;
    const { question } = round;
    const letter = question.kind === 'multipleChoice' ? parseChoiceAnswer(text) : null;
    if (question.kind === 'multipleChoice' ? !letter : !isFillInGuess(text)) return false;
    const membership = this.memberships.get(userId);
    if (!membership) {
      this.reminders.queue(userId, nickname);
      return true;
    }

    let correct: boolean;
    if (question.kind === 'multipleChoice') {
      if (round.answers.has(userId)) return true;
      correct = letter === question.answer;
    } else {
      if (round.answers.get(userId)?.correct) return true;
      const used = round.guesses.get(userId) ?? 0;
      if (used >= this.deps.game.round.fillInMaxGuesses) return true;
      round.guesses.set(userId, used + 1);
      correct = judgeFillIn(text, question, this.deps.game.round.fillInTypoMinLength);
    }

    const answeredBefore = this.answeredByTeam(round);
    let points = 0;
    if (correct) {
      points = pointsForCorrectAnswer(round.correctCount, this.deps.game.scoring);
      round.correctCount += 1;
    }
    // Re-inserting moves the player to the end, so the map follows arrival order.
    round.answers.delete(userId);
    round.answers.set(userId, { userId, nickname, catId: membership.catId, correct, points });
    round.attempts.push({
      userId,
      catId: membership.catId,
      text,
      correct,
      points,
      latencyMs: this.deps.clock.now() - round.openedAt,
    });
    const answeredByTeam = this.answeredByTeam(round);
    if (CAT_IDS.every((catId) => answeredByTeam[catId] === answeredBefore[catId])) return true;
    this.deps.emit({ type: 'round.tick', roundId: round.id, answeredByTeam });
    return true;
  }

  /**
   * Shows a team member their session points and rank within their team, at
   * most once per configured cooldown. A viewer without a team gets nothing:
   * `!diem` is not an answer, so it queues no team reminder either.
   */
  private showScoreCard(userId: string, nickname: string): void {
    const membership = this.memberships.get(userId);
    if (!membership) return;
    const now = this.deps.clock.now();
    const last = this.lastScoreCardAt.get(userId);
    if (last !== undefined && now - last < this.deps.game.commands.scoreCooldownSeconds * 1000) return;
    this.lastScoreCardAt.set(userId, now);

    const pointsOf = (id: string) => this.totals.playerPoints.get(id)?.points ?? 0;
    const teammatePoints = [...this.memberships]
      .filter(([id, m]) => id !== userId && m.catId === membership.catId)
      .map(([id]) => pointsOf(id));
    const points = pointsOf(userId);
    this.deps.emit({
      type: 'player.score',
      userId,
      nickname,
      catId: membership.catId,
      points,
      rank: rankInTeam(points, teammatePoints),
    });
  }

  private closeRound(): void {
    const round = this.round;
    if (!round) return;
    round.closedAt = this.deps.clock.now();
    round.result = this.scoreRound(round);
    round.totalsBeforeRound = copySessionTotals(this.totals);
    addRoundToTotals(this.totals, round.result);
    this.deps.emit({ type: 'round.closed', roundId: round.id, result: round.result });
    const reminder = this.reminders.flush((userId) => this.memberships.has(userId));
    if (reminder) this.deps.emit({ type: 'team.reminder', ...reminder });
  }

  /** Turns the round's answers into round scores and a winner. */
  private scoreRound(round: OpenRound): RoundResultView {
    // The answers map follows arrival order, so correct answers come out fastest first.
    const correct = [...round.answers.values()].filter((a) => a.correct);
    const correctPlayers = correct.map(({ userId, nickname, catId, points }) => ({
      userId,
      nickname,
      catId,
      points,
    }));

    const points = byTeam(() => 0);
    for (const a of correct) points[a.catId] += a.points;
    const active = activeTeamMembers({
      members: [...this.memberships].map(([userId, m]) => [userId, m.catId] as const),
      lastCommentAt: this.lastCommentAt,
      scorers: correct,
      now: this.deps.clock.now(),
      windowMs: this.deps.game.teams.activeTeamMemberWindowSeconds * 1000,
    });
    const comeback = comebackTeams(this.totals.sessionScores);
    const teamScores = roundScores(
      byTeam((catId) => ({ points: points[catId], activeTeamMembers: active[catId] })),
      comeback,
      this.deps.game.scoring.comebackMultiplier,
    );
    const winnerCatId = roundWinner(
      teamScores,
      correct.map((a) => a.catId),
    );

    return {
      answer: round.question.answer,
      correctPlayers,
      teamScores,
      comebackCatIds: comeback,
      winnerCatId,
      topPlayers: topPlayers(correctPlayers, TOP_PLAYERS_LIMIT),
    };
  }

  /** The round winner's cat dances; the other cats look sad. Care actions wait until intermission. */
  private celebrate(): void {
    const winner = this.round?.result?.winnerCatId;
    for (const catId of CAT_IDS) this.playCat(catId, catId === winner ? 'dance' : 'sad');
    this.care.hold();
  }

  private finishRound(): void {
    const round = this.round;
    if (round?.result && round.closedAt !== null) {
      this.completedRounds.push({
        number: round.number,
        closedAt: round.closedAt,
        winnerCatId: round.result.winnerCatId,
        teamScores: round.result.teamScores,
        answers: round.attempts,
      });
      // A crash loses at most the rounds since the last checkpoint.
      if (this.completedRounds.length % this.deps.game.session.checkpointIntervalRounds === 0) {
        this.deps.store.saveSession(sessionProgress(this.sessionRecord()));
      }
    }
    this.round = null;
    // Care actions held through the celebration go first, so a cat never flashes idle in between.
    this.care.release();
    for (const catId of CAT_IDS) this.playCat(catId, 'idle');
    this.publishLeaderboard();
  }

  private publishLeaderboard(): void {
    this.leaderboard = this.buildLeaderboard();
    this.deps.emit({ type: 'leaderboard', leaderboard: this.leaderboard });
  }

  /** The host resumed: a paused answer window reopens with the time it had left. */
  private resumed(remainingMs: number): void {
    const round = this.round;
    if (this.sessionState !== 'answering' || !round || round.result) return;
    round.endsAt = this.deps.clock.now() + remainingMs;
    this.deps.emit({ type: 'round.opened', round: this.roundView(round) });
  }

  /**
   * The host pressed End: an unfinished round is discarded without scoring,
   * the session result is published for `summary`, the session winner cats
   * dance, and the session is stored with its cat and player EXP.
   */
  private endSession(): void {
    // The host pressed End, which is what the stream-stopped warning asked for.
    this.clearWarning('streamEnded');
    const discardedRounds = [...this.lostRounds];
    if (this.round) {
      discardedRounds.push(this.round.number);
      // No points, no round winner, session scores as they were before the round.
      const { totalsBeforeRound } = this.round;
      if (totalsBeforeRound) this.totals = totalsBeforeRound;
      this.round = null;
      this.roundNumber -= 1;
    }
    const outcome = this.sessionOutcome();
    this.showSessionWinners(outcome.winnerCatIds);
    // The summary and its level-up clips come first; care actions wait until idle.
    this.care.hold();
    const { catExpGained, levelUps } = this.applyProgression(outcome, discardedRounds);
    this.sessionResult = {
      teams: rankTeams(outcome.sessionScores, outcome.roundsWon),
      winnerCatIds: outcome.winnerCatIds,
      players: topPlayers(outcome.players, TOP_PLAYERS_LIMIT),
      rounds: outcome.rounds,
      catExpGained,
      levelUps,
    };
    this.deps.emit({ type: 'session.result', result: this.sessionResult });
    this.deps.emit({ type: 'cats.updated', cats: this.catViews() });
    // Every level-up goes out before any new outfit, so the stage plays the level-up clips together.
    for (const levelUp of levelUps) this.deps.emit({ type: 'cat.levelup', ...levelUp });
    for (const { catId, outfitId } of levelUps) {
      if (outfitId === null) continue;
      this.wornOutfits[catId] = outfitId;
      this.deps.emit({ type: 'cat.outfit', catId, outfitId });
    }
  }

  /**
   * Through `summary` the session winner cats dance and the other cats look sad;
   * with no session winner every cat stays idle. Level-up clips return to these.
   */
  private showSessionWinners(winnerCatIds: readonly CatId[]): void {
    for (const catId of CAT_IDS) {
      const state = winnerCatIds.length === 0 ? 'idle' : winnerCatIds.includes(catId) ? 'dance' : 'sad';
      this.playCat(catId, state);
    }
  }

  /** What the store keeps of the running session. */
  private sessionRecord(): SessionRecord {
    if (this.sessionId === null) throw new Error('no session is running');
    return {
      sessionId: this.sessionId,
      startedAt: this.sessionStartedAt,
      completedRounds: this.completedRounds,
      memberships: this.memberships,
      joinedAt: this.joinedAt,
      sightings: this.sightings,
    };
  }

  /**
   * Stores the ended session with its cat and player EXP. Returns the EXP each
   * cat earned and the cats that reached a new level, with the outfit each
   * level-up unlocks.
   */
  private applyProgression(
    outcome: SessionOutcome,
    discardedRounds: number[],
  ): Pick<SessionResultView, 'catExpGained' | 'levelUps'> {
    const { cats, catExpGained, levelUps } = saveEndedSession(
      this.deps.store,
      this.deps.game.progression,
      this.sessionRecord(),
      {
        totals: this.totals,
        winnerCatIds: outcome.winnerCatIds,
        endedAt: this.deps.clock.now(),
        discardedRounds,
      },
      this.catProgress,
    );
    this.catProgress = cats;
    return {
      catExpGained,
      levelUps: levelUps.map(({ catId, level }) => {
        const unlocked = this.unlockedOutfit(catId);
        return { catId, level, outfitId: unlocked === this.wornOutfits[catId] ? null : unlocked };
      }),
    };
  }

  /** Every cat as the overlay shows it: its look, level and progress towards the next level. */
  private catViews(): CatView[] {
    const rules = this.deps.game.progression;
    return this.deps.cats.map(({ id, name, color, outfits }) => {
      const { exp, level } = this.catProgress[id];
      return {
        id,
        name,
        color,
        level,
        exp,
        levelStartExp: levelStartExp(level, rules),
        nextLevelExp: levelStartExp(level + 1, rules),
        outfitId: this.wornOutfits[id],
        outfits: outfits.map((o) => ({ ...o, states: [...o.states] })),
      };
    });
  }

  /** The finished session's result from completed rounds; progression builds on it. */
  private sessionOutcome(): SessionOutcome {
    const { sessionScores, roundsWon, playerPoints } = this.totals;
    return {
      sessionScores: { ...sessionScores },
      roundsWon: { ...roundsWon },
      winnerCatIds: sessionWinners(sessionScores, roundsWon),
      players: [...playerPoints.values()],
      rounds: this.roundNumber,
    };
  }

  /** Leaving `summary`: teams, scores and per-session limits start over for the next session. */
  private resetSession(): void {
    this.sessionId = null;
    this.sessionResult = null;
    this.completedRounds = [];
    this.lostRounds = [];
    this.joinedAt.clear();
    this.sightings.clear();
    this.roundNumber = 0;
    this.memberships.clear();
    this.totals = emptySessionTotals();
    this.reminders = new TeamReminders();
    this.lastScoreCardAt.clear();
    this.care.release();
    for (const catId of CAT_IDS) this.playCat(catId, 'idle');
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
    this.publishLeaderboard();
  }

  private buildLeaderboard(): LeaderboardView {
    return {
      teams: rankTeams(this.totals.sessionScores, this.totals.roundsWon),
      players: topPlayers(this.totals.playerPoints.values(), TOP_PLAYERS_LIMIT),
    };
  }

  /** Sets the clip the game wants a cat in; a care action playing stays on screen until it ends. */
  private playCat(catId: CatId, state: CatPlayState): void {
    this.gameState[catId] = state;
    this.showCat(catId);
  }

  /**
   * Tells the overlay when the clip a cat shows changes: its care action, else
   * its game state, which is idle while the host pauses.
   */
  private showCat(catId: CatId): void {
    const action = this.care.playing(catId);
    const state = action?.state ?? (this.paused ? 'idle' : this.gameState[catId]);
    const itemId = action?.itemId ?? null;
    if (this.catPlay[catId] === state && this.catItems[catId] === itemId) return;
    this.catPlay[catId] = state;
    this.catItems[catId] = itemId;
    this.deps.emit({ type: 'cat.play', catId, state, outfitId: this.wornOutfits[catId], itemId });
  }

  /** The highest outfit the cat's level unlocks. */
  private unlockedOutfit(catId: CatId): string {
    const outfits = this.deps.cats.find((c) => c.id === catId)?.outfits ?? [];
    return outfits.length > 0 ? outfitForLevel(outfits, this.catProgress[catId].level).id : DEFAULT_OUTFIT_ID;
  }

  private roundView(round: OpenRound): RoundView {
    const { question } = round;
    return {
      roundId: round.id,
      number: round.number,
      prompt: question.prompt,
      choices: question.kind === 'multipleChoice' ? [...question.choices] : null,
      guessLimit: question.kind === 'fillIn' ? this.deps.game.round.fillInMaxGuesses : null,
      endsAt: round.endsAt,
      answeredByTeam: this.answeredByTeam(round),
      result: round.result,
    };
  }

  private answeredByTeam(round: OpenRound): Record<CatId, number> {
    const counts = byTeam(() => 0);
    for (const answer of round.answers.values()) counts[answer.catId] += 1;
    return counts;
  }

  private join(userId: string, nickname: string, catId: CatId): void {
    // The session's teams are final once the host has ended it.
    if (this.sessionState === 'summary') return;
    const result = joinTeam(
      this.memberships.get(userId),
      catId,
      this.deps.game.teams.maxSwitchesPerSession,
    );
    if (result.kind !== 'joined' && result.kind !== 'switched') return;

    this.memberships.set(userId, result.membership);
    if (!this.joinedAt.has(userId)) this.joinedAt.set(userId, this.deps.clock.now());
    const switched = result.kind === 'switched';
    this.deps.emit({ type: 'team.joined', userId, nickname, catId, switched });
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
  }

  private teams(): TeamView[] {
    const counts = countMembers(this.memberships.values());
    return CAT_IDS.map((catId) => ({ catId, members: counts[catId] }));
  }

  private sanitizeEvent(event: LiveEvent): LiveEvent {
    const { sanitize } = this.deps;
    switch (event.type) {
      case 'chat':
        return { ...event, nickname: sanitize(event.nickname), text: sanitize(event.text) };
      case 'gift':
      case 'follow':
      case 'roomJoin':
        return { ...event, nickname: sanitize(event.nickname) };
      default:
        return event;
    }
  }
}
