import {
  CAT_IDS,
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
  type SessionState,
  type SessionView,
  type StageEvent,
  type TeamView,
} from '@miu/shared';
import { createActor, type Actor } from 'xstate';
import { vi } from '@miu/shared/i18n/vi';
import type { Clock } from '../clock.js';
import type { CatConfig, GameConfig } from '../config.js';
import type { Sanitize } from '../moderation.js';
import type { Question, QuestionSource } from '../questions/index.js';
import type { GameStore } from '../store/index.js';
import { activeTeamMembers } from './activity.js';
import { isFillInGuess, isScoreCommand, judgeFillIn, parseChoiceAnswer } from './answers.js';
import { TOP_PLAYERS_LIMIT, rankInTeam, rankTeams, topPlayers } from './leaderboard.js';
import { TeamReminders } from './reminders.js';
import { comebackTeams, pointsForCorrectAnswer, roundScores, roundToHundredths } from './scoring.js';
import { createSessionMachine, type SessionMachineEvent } from './session-machine.js';
import { countMembers, joinTeam, parseTeamCommand, type Membership } from './teams.js';
import { roundWinner } from './winners.js';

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
  /** Persistence for sessions and rounds. */
  store: GameStore;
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
  endsAt: number;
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
}

const zeroByTeam = (): Record<CatId, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0 });

export type HostCommandResult = { ok: true } | { ok: false; error: string };

const HOST_COMMAND_EVENTS: Record<HostCommand['type'], SessionMachineEvent> = {
  startSession: { type: 'START' },
  nextRound: { type: 'NEXT_ROUND' },
};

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
  private roundNumber = 0;
  /** Database id of the running session; null before Start. */
  private sessionId: number | null = null;
  private round: OpenRound | null = null;
  /** When each player last made a chat comment that was not an answer. */
  private readonly lastCommentAt = new Map<string, number>();
  private readonly sessionScores = zeroByTeam();
  private readonly roundsWon = zeroByTeam();
  /** Session points per player, in the order players first scored. */
  private readonly playerPoints = new Map<string, PlayerResultView>();
  /** The leaderboard as last published at intermission. */
  private leaderboard: LeaderboardView = this.buildLeaderboard();
  private readonly catPlay: Record<CatId, CatPlayState> = { 1: 'idle', 2: 'idle', 3: 'idle', 4: 'idle' };
  private readonly reminders = new TeamReminders();
  /** When each player last got a `!diem` card, for the per-player cooldown. */
  private readonly lastScoreCardAt = new Map<string, number>();

  constructor(private readonly deps: GameEngineDeps) {
    this.bridge = { mode: deps.bridgeMode, status: 'disconnected' };
    const machine = createSessionMachine({
      answeringMs: deps.game.round.answeringSeconds * 1000,
      revealMs: deps.game.round.revealSeconds * 1000,
      celebrateMs: deps.game.round.celebrateSeconds * 1000,
      openRound: () => this.openRound(),
      closeRound: () => this.closeRound(),
      hasRoundWinner: () => this.round?.result?.winnerCatId != null,
      celebrate: () => this.celebrate(),
      finishRound: () => this.finishRound(),
    });
    this.session = createActor(machine, { clock: deps.clock });
    this.session.subscribe((snapshot) => {
      const state = snapshot.value as SessionState;
      if (state === this.sessionState) return;
      this.sessionState = state;
      this.deps.emit({ type: 'session.state', session: this.sessionView() });
    });
    this.session.start();
  }

  /** Applies a host command from the admin panel. */
  command(command: HostCommand): HostCommandResult {
    const event = HOST_COMMAND_EVENTS[command.type];
    if (!this.session.getSnapshot().can(event)) {
      return { ok: false, error: `${command.type} is not allowed in state ${this.sessionState}` };
    }
    this.session.send(event);
    if (command.type === 'startSession') {
      this.sessionId = this.deps.store.startSession(this.deps.clock.now());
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
        this.bridge = { ...this.bridge, status: event.status, detail: event.detail };
        this.deps.emit({ type: 'bridge.status', bridge: this.bridge });
        break;
      case 'gift':
      case 'like':
      case 'roomJoin':
        // Handled in later milestones (gifts → items, likes → petting).
        break;
    }
  }

  snapshot(): GameSnapshot {
    return {
      cats: this.deps.cats.map(({ id, name, color }) => ({ id, name, color })),
      teams: this.teams(),
      viewers: this.viewers,
      bridge: this.bridge,
      session: this.sessionView(),
      round: this.round ? this.roundView(this.round) : null,
      leaderboard: this.leaderboard,
      catPlay: { ...this.catPlay },
    };
  }

  private sessionView(): SessionView {
    return { state: this.sessionState, roundNumber: this.roundNumber };
  }

  private openRound(): void {
    if (this.sessionId === null) throw new Error('a round opened outside a session');
    const now = this.deps.clock.now();
    const pick = this.deps.questions.next();
    if (pick.reused) {
      const days = this.deps.game.questions.repeatWindowDays;
      this.deps.emit({
        type: 'admin.warning',
        warning: { kind: 'questionBankExhausted', text: vi.adminWarning.questionBankExhausted(days) },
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
      endsAt: now + this.deps.game.round.answeringSeconds * 1000,
      answers: new Map(),
      guesses: new Map(),
      correctCount: 0,
      result: null,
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
    if (this.session.getSnapshot().value !== 'answering' || !round || round.result) return false;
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
      correct = judgeFillIn(text, question);
    }

    const before = this.answeredByTeam(round);
    // Re-inserting moves the player to the end, so the map follows arrival order.
    round.answers.delete(userId);
    round.answers.set(userId, {
      userId,
      nickname,
      catId: membership.catId,
      correct,
      points: correct ? pointsForCorrectAnswer(round.correctCount++, this.deps.game.scoring) : 0,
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
    round.result = this.scoreRound(round);
    this.deps.emit({ type: 'round.closed', roundId: round.id, result: round.result });
    const reminder = this.reminders.flush((userId) => this.memberships.has(userId));
    if (reminder) this.deps.emit({ type: 'team.reminder', ...reminder });
  }

  /** Turns the round's answers into round scores and a winner, and adds them to the session. */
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
      windowMs: this.deps.game.teams.activeMemberWindowSeconds * 1000,
    });
    const comeback = comebackTeams(this.sessionScores);
    const teamScores = roundScores(
      {
        1: { points: points[1], activeMembers: active[1] },
        2: { points: points[2], activeMembers: active[2] },
        3: { points: points[3], activeMembers: active[3] },
        4: { points: points[4], activeMembers: active[4] },
      },
      comeback,
      this.deps.game.scoring.comebackMultiplier,
    );
    const winnerCatId = roundWinner(
      teamScores,
      correct.map((a) => a.catId),
    );

    for (const catId of CAT_IDS) {
      this.sessionScores[catId] = roundToHundredths(this.sessionScores[catId] + teamScores[catId]);
    }
    if (winnerCatId !== null) this.roundsWon[winnerCatId] += 1;
    for (const p of correctPlayers) {
      const total = (this.playerPoints.get(p.userId)?.points ?? 0) + p.points;
      this.playerPoints.set(p.userId, { ...p, points: total });
    }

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

  private finishRound(): void {
    this.round = null;
    for (const catId of CAT_IDS) this.playCat(catId, 'idle');
    this.leaderboard = this.buildLeaderboard();
    this.deps.emit({ type: 'leaderboard', leaderboard: this.leaderboard });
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
    const result = joinTeam(
      this.memberships.get(userId),
      catId,
      this.deps.game.teams.maxSwitchesPerSession,
    );
    if (result.kind !== 'joined' && result.kind !== 'switched') return;

    this.memberships.set(userId, result.membership);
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
