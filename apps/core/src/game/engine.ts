import {
  CAT_IDS,
  type AdminWarning,
  type AdminWarningKind,
  type BridgeMode,
  type BridgeView,
  type CatId,
  type CatPlayState,
  type GameSnapshot,
  type HostCommand,
  type LeaderboardView,
  type PlayerResultView,
  type LiveEvent,
  type RoundResultView,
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
  SessionProgress,
} from '../store/index.js';
import { activeTeamMembers } from './activity.js';
import { isFillInGuess, isScoreCommand, judgeFillIn, parseChoiceAnswer } from './answers.js';
import { TOP_PLAYERS_LIMIT, rankInTeam, rankTeams, topPlayers } from './leaderboard.js';
import { catExpGains, levelForExp, weekKey } from './progression.js';
import { TeamReminders } from './reminders.js';
import { comebackTeams, pointsForCorrectAnswer, roundScores, roundToHundredths } from './scoring.js';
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
  bridgeMode: BridgeMode;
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
  /** The session totals before this round's result was added; End restores them. */
  before: SessionTotals | null;
}

/** A player as seen in this session: raw nickname (stored, never shown) and when. */
interface Sighting {
  nickname: string;
  firstSeenAt: number;
  lastSeenAt: number;
}

/** What a round adds to: restored when End discards a revealed round. */
interface SessionTotals {
  sessionScores: Record<CatId, number>;
  roundsWon: Record<CatId, number>;
  playerPoints: Map<string, PlayerResultView>;
}

const zeroByTeam = (): Record<CatId, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0 });

export type HostCommandResult = { ok: true } | { ok: false; error: string };

type SessionCommand = Exclude<HostCommand, { type: 'resolveUnfinishedSession' }>;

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
export interface SessionOutcome {
  /** Database id of the session. */
  sessionId: number;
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
  private readonly catProgress: Record<CatId, CatProgress>;
  private round: OpenRound | null = null;
  /** When each player last made a chat comment that was not an answer. */
  private readonly lastCommentAt = new Map<string, number>();
  private sessionScores = zeroByTeam();
  private roundsWon = zeroByTeam();
  /** Session points per player, in the order players first scored. */
  private playerPoints = new Map<string, PlayerResultView>();
  /** The leaderboard as last published at intermission. */
  private leaderboard: LeaderboardView = this.buildLeaderboard();
  private readonly catPlay: Record<CatId, CatPlayState> = { 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' };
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

  constructor(private readonly deps: GameEngineDeps) {
    this.bridge = { mode: deps.bridgeMode, status: 'disconnected' };
    const stored = new Map(deps.store.loadCats(deps.cats).map((cat) => [cat.id, cat]));
    const progressOf = (id: CatId): CatProgress => stored.get(id) ?? { id, exp: 0, level: 1 };
    this.catProgress = { 1: progressOf(1), 2: progressOf(2), 3: progressOf(3), 4: progressOf(4) };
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
      this.sessionState = state;
      this.paused = paused;
      this.autoAdvance = autoAdvance;
      this.deps.emit({ type: 'session.state', session: this.sessionView() });
    });
    this.session.start();
    this.unfinished = deps.store.unfinishedSession() ?? null;
    if (this.unfinished) {
      this.deps.emit({ type: 'session.unfinished', unfinished: this.unfinishedView() });
    }
  }

  /** Applies a host command from the admin panel. */
  command(command: HostCommand): HostCommandResult {
    if (command.type === 'resolveUnfinishedSession') return this.resolveUnfinished(command.choice);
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
        this.deps.emit({ type: 'toast', kind: 'follow', text: vi.toast.follow(event.nickname) });
        break;
      case 'viewers':
        this.viewers = event.count;
        this.deps.emit({ type: 'viewers.updated', count: event.count });
        break;
      case 'connection':
        // Never ends a session: only the host does that.
        this.bridge = { ...this.bridge, status: event.status, detail: event.detail };
        this.deps.emit({ type: 'bridge.status', bridge: this.bridge });
        break;
      case 'streamEnd':
        // The session keeps running; the host must press End to save EXP.
        if (this.sessionState !== 'idle' && this.sessionState !== 'summary') {
          this.raiseWarning({ kind: 'streamEnded', text: vi.adminWarning.streamEnded });
        }
        break;
      case 'gift':
      case 'like':
      case 'roomJoin':
        // Handled in later milestones (gifts → items, likes → petting). They
        // never touch scores or EXP.
        break;
    }
    if (raw.type === 'chat') this.sawPlayer(raw.userId, raw.nickname);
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

  snapshot(): GameSnapshot {
    return {
      cats: this.deps.cats.map(({ id, name, color }) => ({
        id,
        name,
        color,
        level: this.catProgress[id].level,
      })),
      teams: this.teams(),
      viewers: this.viewers,
      bridge: this.bridge,
      session: this.sessionView(),
      round: this.round ? this.roundView(this.round) : null,
      leaderboard: this.leaderboard,
      catPlay: { ...this.catPlay },
      sessionResult: this.sessionResult,
      unfinishedSession: this.unfinishedView(),
      warnings: [...this.warnings.values()],
    };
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

  /**
   * The host's answer to the startup prompt. Both choices first restore the
   * session from its last checkpoint. Resume forgets the rounds lost since
   * then and carries on in the lobby or intermission; End ends the session
   * at once, saving EXP from the checkpoint.
   */
  private resolveUnfinished(choice: 'resume' | 'end'): HostCommandResult {
    const checkpoint = this.unfinished;
    if (!checkpoint) return { ok: false, error: 'there is no unfinished session to resolve' };
    this.unfinished = null;
    this.deps.emit({ type: 'session.unfinished', unfinished: null });
    if (choice === 'resume') {
      this.deps.store.dropRounds(checkpoint.sessionId, checkpoint.lostRounds);
    } else {
      this.lostRounds = [...checkpoint.lostRounds];
    }
    this.restore(checkpoint);
    const into = choice === 'end' ? 'summary' : checkpoint.rounds.length > 0 ? 'intermission' : 'lobby';
    this.session.send({ type: 'RECOVER', into });
    return { ok: true };
  }

  /** Brings back a session's teams, session scores, player points and round count from its checkpoint. */
  private restore(checkpoint: SessionCheckpoint): void {
    this.sessionId = checkpoint.sessionId;
    this.sessionStartedAt = checkpoint.startedAt;
    this.memberships.clear();
    this.joinedAt.clear();
    for (const m of checkpoint.memberships) {
      this.memberships.set(m.userId, { catId: m.catId, switches: m.switches });
      this.joinedAt.set(m.userId, m.joinedAt);
    }
    this.completedRounds = [...checkpoint.rounds];
    this.roundNumber = Math.max(0, ...checkpoint.rounds.map((r) => r.number));
    this.sessionScores = zeroByTeam();
    this.roundsWon = zeroByTeam();
    this.playerPoints = new Map();
    for (const round of checkpoint.rounds) {
      const correctPlayers = round.answers
        .filter((a) => a.correct)
        .map(({ userId, catId, points }) => ({
          userId,
          nickname: this.deps.sanitize(checkpoint.nicknames.get(userId) ?? userId),
          catId,
          points,
        }));
      this.commitRound({ teamScores: round.teamScores, winnerCatId: round.winnerCatId, correctPlayers });
    }
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
    this.publishLeaderboard();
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
      before: null,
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

    const before = this.answeredByTeam(round);
    const points = correct ? pointsForCorrectAnswer(round.correctCount++, this.deps.game.scoring) : 0;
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
    if (CAT_IDS.every((catId) => answeredByTeam[catId] === before[catId])) return true;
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

    const pointsOf = (id: string) => this.playerPoints.get(id)?.points ?? 0;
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
    round.before = {
      sessionScores: { ...this.sessionScores },
      roundsWon: { ...this.roundsWon },
      playerPoints: new Map(this.playerPoints),
    };
    this.commitRound(round.result);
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

    const points = zeroByTeam();
    for (const a of correct) points[a.catId] += a.points;
    const active = activeTeamMembers({
      members: [...this.memberships].map(([userId, m]) => [userId, m.catId] as const),
      lastCommentAt: this.lastCommentAt,
      scorers: correct,
      now: this.deps.clock.now(),
      windowMs: this.deps.game.teams.activeTeamMemberWindowSeconds * 1000,
    });
    const comeback = comebackTeams(this.sessionScores);
    const teamScores = roundScores(
      {
        1: { points: points[1], activeTeamMembers: active[1] },
        2: { points: points[2], activeTeamMembers: active[2] },
        3: { points: points[3], activeTeamMembers: active[3] },
        4: { points: points[4], activeTeamMembers: active[4] },
      },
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

  /** The round winner's cat dances; the other cats look sad. */
  private celebrate(): void {
    const winner = this.round?.result?.winnerCatId;
    for (const catId of CAT_IDS) this.playCat(catId, catId === winner ? 'dance' : 'sad');
  }

  /** Adds a played round's scores, round winner and player points to the session. */
  private commitRound(
    result: Pick<RoundResultView, 'teamScores' | 'winnerCatId' | 'correctPlayers'>,
  ): void {
    for (const catId of CAT_IDS) {
      this.sessionScores[catId] = roundToHundredths(
        this.sessionScores[catId] + result.teamScores[catId],
      );
    }
    if (result.winnerCatId !== null) this.roundsWon[result.winnerCatId] += 1;
    for (const p of result.correctPlayers) {
      const total = (this.playerPoints.get(p.userId)?.points ?? 0) + p.points;
      this.playerPoints.set(p.userId, { ...p, points: total });
    }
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
        this.deps.store.saveSession(this.sessionProgress());
      }
    }
    this.round = null;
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
   * the session result is published for `summary`, and the session is stored
   * with its cat and player EXP.
   */
  private endSession(): void {
    // The host pressed End, which is what the stream-stopped warning asked for.
    this.clearWarning('streamEnded');
    const discardedRounds = [...this.lostRounds];
    if (this.round) {
      discardedRounds.push(this.round.number);
      // No points, no round winner, session scores as they were before the round.
      const { before } = this.round;
      if (before) {
        this.sessionScores = before.sessionScores;
        this.roundsWon = before.roundsWon;
        this.playerPoints = before.playerPoints;
      }
      this.round = null;
      this.roundNumber -= 1;
    }
    for (const catId of CAT_IDS) this.playCat(catId, 'idle');
    const outcome = this.sessionOutcome();
    this.sessionResult = {
      teams: rankTeams(outcome.sessionScores, outcome.roundsWon),
      winnerCatIds: outcome.winnerCatIds,
      players: topPlayers(outcome.players, TOP_PLAYERS_LIMIT),
      rounds: outcome.rounds,
    };
    this.deps.emit({ type: 'session.result', result: this.sessionResult });
    this.applyProgression(outcome, discardedRounds);
  }

  /** The session's progress as the store keeps it; End adds the ending. */
  private sessionProgress(discardedRounds: number[] = []): SessionProgress {
    if (this.sessionId === null) throw new Error('no session is running');
    return {
      sessionId: this.sessionId,
      rounds: [...this.completedRounds],
      discardedRounds,
      memberships: [...this.memberships].map(([userId, m]) => ({
        userId,
        catId: m.catId,
        switches: m.switches,
        joinedAt: this.joinedAt.get(userId) ?? this.sessionStartedAt,
      })),
      players: [...this.sightings].map(([userId, seen]) => ({ userId, ...seen })),
    };
  }

  /**
   * Stores the ended session, grows each cat's EXP by its team's session
   * score (with the session winner bonus) and each player's EXP by their
   * session points, then shows every cat that reached a new level.
   */
  private applyProgression(outcome: SessionOutcome, discardedRounds: number[]): void {
    const rules = this.deps.game.progression;
    const gains = catExpGains(outcome.sessionScores, outcome.winnerCatIds, rules.sessionWinnerBonus);
    const cats = CAT_IDS.map((id): CatProgress => {
      const exp = this.catProgress[id].exp + gains[id];
      return { id, exp, level: levelForExp(exp, rules) };
    });

    this.deps.store.saveSession(this.sessionProgress(discardedRounds), {
      endedAt: this.deps.clock.now(),
      winnerCatIds: outcome.winnerCatIds,
      cats,
      playerExp: outcome.players.map((p) => ({ userId: p.userId, gain: p.points })),
      weekKey: weekKey(this.sessionStartedAt, rules.weeklyResetUtcOffsetHours),
    });

    for (const cat of cats) {
      const before = this.catProgress[cat.id].level;
      this.catProgress[cat.id] = cat;
      if (cat.level > before) this.deps.emit({ type: 'cat.levelup', catId: cat.id, level: cat.level });
    }
  }

  /** The finished session's result from completed rounds; progression builds on it. */
  private sessionOutcome(): SessionOutcome {
    if (this.sessionId === null) throw new Error('a session ended without starting');
    return {
      sessionId: this.sessionId,
      sessionScores: { ...this.sessionScores },
      roundsWon: { ...this.roundsWon },
      winnerCatIds: sessionWinners(this.sessionScores, this.roundsWon),
      players: [...this.playerPoints.values()],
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
    this.sessionScores = zeroByTeam();
    this.roundsWon = zeroByTeam();
    this.playerPoints = new Map();
    this.reminders = new TeamReminders();
    this.lastScoreCardAt.clear();
    this.deps.emit({ type: 'teams.updated', teams: this.teams() });
    this.publishLeaderboard();
  }

  private buildLeaderboard(): LeaderboardView {
    return {
      teams: rankTeams(this.sessionScores, this.roundsWon),
      players: topPlayers(this.playerPoints.values(), TOP_PLAYERS_LIMIT),
    };
  }

  private playCat(catId: CatId, state: CatPlayState): void {
    if (this.catPlay[catId] === state) return;
    this.catPlay[catId] = state;
    this.deps.emit({ type: 'cat.play', catId, state });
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
    const counts: Record<CatId, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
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
